// Class tint utilities, written out in full so Tailwind finds them. Each tint passes 4.5:1 on card and background (scripts/check-contrast.mjs).
export const tint = {
  blue: {
    bg: "bg-tint-blue",
    text: "text-tint-blue",
    border: "border-tint-blue",
    activeBorder: "data-[status=active]:border-tint-blue",
  },
  teal: {
    bg: "bg-tint-teal",
    text: "text-tint-teal",
    border: "border-tint-teal",
    activeBorder: "data-[status=active]:border-tint-teal",
  },
  green: {
    bg: "bg-tint-green",
    text: "text-tint-green",
    border: "border-tint-green",
    activeBorder: "data-[status=active]:border-tint-green",
  },
  amber: {
    bg: "bg-tint-amber",
    text: "text-tint-amber",
    border: "border-tint-amber",
    activeBorder: "data-[status=active]:border-tint-amber",
  },
  rose: {
    bg: "bg-tint-rose",
    text: "text-tint-rose",
    border: "border-tint-rose",
    activeBorder: "data-[status=active]:border-tint-rose",
  },
  violet: {
    bg: "bg-tint-violet",
    text: "text-tint-violet",
    border: "border-tint-violet",
    activeBorder: "data-[status=active]:border-tint-violet",
  },
} as const;

export type Tint = keyof typeof tint;
