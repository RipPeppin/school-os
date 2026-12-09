// The only file in this module that talks to the API (ADR 0002).
import { useQuery } from "@tanstack/react-query";
import { useApi } from "@school-os/contract/react";

export function useMyClasses() {
  const api = useApi();
  return useQuery(api.classes.mine.queryOptions());
}

export function useRoster(classId: string) {
  const api = useApi();
  return useQuery(api.classes.roster.queryOptions({ input: { classId } }));
}
