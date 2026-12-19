import { useEffect, useState } from "react";

// Three routes: "/", "/join/:invite", "/ride/:tripId". The servers send index.html for each.
export function usePath() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const update = () => setPath(location.pathname);
    addEventListener("popstate", update);
    return () => removeEventListener("popstate", update);
  }, []);
  return path;
}

export function navigate(to: string, replace = false) {
  history[replace ? "replaceState" : "pushState"]({}, "", to);
  dispatchEvent(new PopStateEvent("popstate"));
  scrollTo(0, 0);
}
