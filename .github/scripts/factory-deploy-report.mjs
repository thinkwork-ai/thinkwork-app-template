#!/usr/bin/env node
// Auto-Done on deploy: a release workflow's last step tells Factory which commit it deployed, so
// every task whose PR that commit holds ends Done · deployed however the release was started.
//
// It proves the job with its GitHub OIDC token (the job needs `id-token: write`; the audience is
// Factory's origin), asks Factory which PRs to check, reads each PR's merge commit with the job's
// own GITHUB_TOKEN (`pull-requests: read`), asks git whether the deployed commit holds it (the job
// must have checked out the repository's history, `fetch-depth: 0`), and reports the result. No
// credential is printed, passed on the command line or sent anywhere but the API it belongs to.
//
// Env: FACTORY_URL (Factory's origin), DEPLOYED_SHA, GH_TOKEN, and the runner's own
// GITHUB_REPOSITORY, GITHUB_API_URL, ACTIONS_ID_TOKEN_REQUEST_URL and ACTIONS_ID_TOKEN_REQUEST_TOKEN.
import { execFileSync } from "node:child_process";

const need = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

const factory = new URL(need("FACTORY_URL")).origin;
const sha = need("DEPLOYED_SHA");
const repository = need("GITHUB_REPOSITORY");
const api = (process.env.GITHUB_API_URL || "https://api.github.com").replace(
  /\/+$/,
  "",
);
const ghToken = need("GH_TOKEN");
if (!/^[0-9a-f]{40}$/.test(sha))
  throw new Error("DEPLOYED_SHA is not a full commit");

async function oidcToken() {
  const url = new URL(need("ACTIONS_ID_TOKEN_REQUEST_URL"));
  url.searchParams.set("audience", factory);
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${need("ACTIONS_ID_TOKEN_REQUEST_TOKEN")}`,
    },
  });
  if (!response.ok)
    throw new Error(
      `the job's OIDC token was refused (${response.status}); does the job have id-token: write?`,
    );
  const { value } = await response.json();
  if (typeof value !== "string")
    throw new Error("the runner returned no OIDC token");
  return value;
}

async function factoryCall(path, token, body) {
  const response = await fetch(`${factory}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok)
    throw new Error(`Factory answered ${path} with ${response.status}`);
  return response.json();
}

/** Whether `commit` is in the deployed commit's history: git's answer, never a guess. */
function inDeploy(commit) {
  try {
    execFileSync("git", ["cat-file", "-e", `${commit}^{commit}`], {
      stdio: "ignore",
    });
  } catch {
    // The checkout holds the deployed commit's whole history, so a commit it lacks is not in it.
    return "not_carried";
  }
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", commit, sha], {
      stdio: "ignore",
    });
    return "carried";
  } catch (error) {
    return error.status === 1 ? "not_carried" : "unknown";
  }
}

async function statusOf(number) {
  try {
    const response = await fetch(`${api}/repos/${repository}/pulls/${number}`, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${ghToken}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) return "unknown";
    const pr = await response.json();
    if (!pr.merged_at) return "not_merged";
    return typeof pr.merge_commit_sha === "string" &&
      /^[0-9a-f]{40}$/.test(pr.merge_commit_sha)
      ? inDeploy(pr.merge_commit_sha)
      : "unknown";
  } catch {
    return "unknown";
  }
}

const { pullRequests: numbers } = await factoryCall(
  "/api/deploys/v1/candidates",
  await oidcToken(),
  {},
);
const pullRequests = [];
for (let i = 0; i < numbers.length; i += 8) {
  const batch = numbers.slice(i, i + 8);
  const statuses = await Promise.all(batch.map(statusOf));
  batch.forEach((number, j) =>
    pullRequests.push({ number, status: statuses[j] }),
  );
}
// A fresh token: reading many PRs can outlast the first one.
const { moved } = await factoryCall(
  "/api/deploys/v1/reports",
  await oidcToken(),
  { sha, pullRequests },
);
const carried = pullRequests.filter((pr) => pr.status === "carried").length;
console.log(
  `Factory: checked ${pullRequests.length} PRs against ${sha.slice(0, 12)}, ${carried} in this deploy; ${moved} tasks moved to Done · deployed.`,
);
