import { useActionQuery } from "@agent-native/core/client/hooks";

/**
 * What a page calls the environment it is in, from the server's own setting: `Test` on Test, and
 * nothing on Production. A web address is no guide: Test's does not have to say so.
 */
export function useEnvironmentLabel(): string | null {
  const { data } = useActionQuery<{ environment: string | null }>(
    "get-studio-shell",
    {},
  );
  const name = data?.environment?.trim();
  return name && name.toLowerCase() !== "production" ? name : null;
}
