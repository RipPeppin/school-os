// The only file in this module that talks to the API (ADR 0002).
import { useQuery } from "@tanstack/react-query";
import { useApi } from "@school-os/contract/react";

export function useMe() {
  const api = useApi();
  return useQuery(api.people.me.queryOptions());
}

export function useMyClasses() {
  const api = useApi();
  return useQuery(api.classes.mine.queryOptions());
}

export function useAgenda() {
  const api = useApi();
  return useQuery(api.agenda.mine.queryOptions());
}
