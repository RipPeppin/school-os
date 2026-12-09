import { Link } from "@tanstack/react-router";
import { CircleHelpIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { buttonVariants } from "@school-os/ui/components/button";

// shortcut: opens the Help page; the in-place help sheet comes with the help site (#29).
/** "?" in the header: how to do what this screen is for. */
export function HelpButton() {
  const { t } = useTranslation();
  return (
    <Link to="/help" className={buttonVariants({ variant: "ghost", size: "sm" })}>
      <CircleHelpIcon />
      <span className="max-sm:sr-only">{t("help.button")}</span>
    </Link>
  );
}
