/** An editor whose save failed (issue 739). */
export const saveProblem = {
  lost: "If you save yours, everything changed in the other version is lost. If you load the other version, everything you changed here is lost.",
  saveMine: "Save mine in place of the other version",
  loadTheirs: "Drop mine and load the other version",
  loading: "Loading the other version…",
  loadFailed: "The other version didn't load. Your draft is still here. Try again.",
  deleted:
    "This was deleted while you were editing, so it can't be saved. Your draft stays here, so you can copy from it.",
  unsure:
    "We couldn't tell if this was saved. It may not have been. Your changes are still here, so save again.",
  unsureNew:
    "We couldn't tell if this was saved. It may not have been. Your draft is still here. Check the class's list first, because saving again could add it twice.",
};
