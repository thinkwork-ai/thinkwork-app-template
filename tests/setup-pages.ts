/**
 * How long a page test waits for something to appear. The library's own second is less than one step
 * takes on GitHub's small machines; a wait still ends as soon as the thing is there.
 */
if (typeof document !== "undefined") {
  const { configure } = await import("@testing-library/react");
  configure({ asyncUtilTimeout: 10_000 });
}

export {};
