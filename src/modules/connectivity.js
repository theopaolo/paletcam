// Treat an unknown network state as online. Even when online, a request can
// still fail, so only a server acknowledgement may clear pending work.
export function isOnline() {
  return globalThis.navigator?.onLine !== false;
}

/**
 * Installed mobile apps can miss the online event while suspended.
 * @param {() => void} resume
 */
export function onNetworkResume(resume) {
  function onVisible() {
    if (globalThis.document?.visibilityState === "visible" && isOnline()) resume();
  }

  globalThis.addEventListener?.("online", resume);
  globalThis.document?.addEventListener?.("visibilitychange", onVisible);
  return () => {
    globalThis.removeEventListener?.("online", resume);
    globalThis.document?.removeEventListener?.("visibilitychange", onVisible);
  };
}
