import { useEffect, useState } from "react";
import { DEFAULT_PLANS, mergePlans } from "../lib/plans.js";
import { fetchPublic } from "./supportApi.js";

// Plans as the team last saved them; the built-in defaults until the request returns.
export default function usePlans() {
  const [plans, setPlans] = useState(DEFAULT_PLANS);
  useEffect(() => {
    let alive = true;
    fetchPublic("plans").then((d) => {
      // Re-validated here so a bad response can't break the pricing screen.
      if (alive && Array.isArray(d?.plans)) setPlans(mergePlans(Object.fromEntries(d.plans.map((p) => [p.id, p]))));
    });
    return () => { alive = false; };
  }, []);
  return plans;
}

