// The only file in this module that talks to the API (ADR 0002).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "@school-os/contract/react";
import { applyMove } from "./move.ts";

export function useBoards() {
  const api = useApi();
  return useQuery(api.projects.boards.list.queryOptions());
}

export function useBoard(boardId: string) {
  const api = useApi();
  return useQuery(api.projects.boards.get.queryOptions({ input: { boardId } }));
}

export function useStaff() {
  const api = useApi();
  return useQuery(api.people.staff.queryOptions());
}

/** Every change refetches the boards and the open board, so counts and order stay true. */
function useRefresh() {
  const api = useApi();
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: api.projects.key() });
}

export function useCreateBoard() {
  const api = useApi();
  const onSettled = useRefresh();
  return useMutation(api.projects.boards.create.mutationOptions({ onSettled }));
}

export function useRenameColumn() {
  const api = useApi();
  const onSettled = useRefresh();
  return useMutation(api.projects.columns.update.mutationOptions({ onSettled }));
}

export function useCreateCard() {
  const api = useApi();
  const onSettled = useRefresh();
  return useMutation(api.projects.cards.create.mutationOptions({ onSettled }));
}

/** Edit or archive. */
export function useUpdateCard() {
  const api = useApi();
  const onSettled = useRefresh();
  return useMutation(api.projects.cards.update.mutationOptions({ onSettled }));
}

/** Moves show at once; a failed move puts the card back. */
export function useMoveCard(boardId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const onSettled = useRefresh();
  const queryKey = api.projects.boards.get.queryKey({ input: { boardId } });
  return useMutation(
    api.projects.cards.move.mutationOptions({
      onMutate: async ({ cardId, columnId, position }) => {
        await queryClient.cancelQueries({ queryKey });
        const before = queryClient.getQueryData(queryKey);
        if (before)
          queryClient.setQueryData(queryKey, {
            ...before,
            cards: applyMove(before.cards, cardId, columnId, position),
          });
        return { before };
      },
      onError: (_error, _input, context) => {
        if (context?.before) queryClient.setQueryData(queryKey, context.before);
      },
      onSettled,
    }),
  );
}
