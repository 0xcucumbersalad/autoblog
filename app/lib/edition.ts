import { useRouteLoaderData } from "react-router";
import { SOURCE_REPO, type Edition } from "../../shared/edition";

/** Current edition from the root loader (cloud when unknown). */
export function useEdition(): Edition {
  const data = useRouteLoaderData("root") as { edition?: Edition } | undefined;
  return data?.edition ?? "cloud";
}

export { SOURCE_REPO };
