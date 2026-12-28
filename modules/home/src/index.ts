export { manifest } from "./manifest.ts";
export { HomePage } from "./pages/home.tsx";
export { WorkPage } from "./pages/work.tsx";
export { MemoPage } from "./pages/memo.tsx";
// Shared with a family's class pages, so a family sees the same list and switcher everywhere.
export { ChildSwitcher } from "./widgets/child-switcher.tsx";
export { GradeList } from "./widgets/grade-list.tsx";
export { TodoList } from "./widgets/todo-list.tsx";
// Shared with a class's Announcements tab, so every list reads and posts the same way.
export { AnnouncementList } from "./widgets/announcement-list.tsx";
export { NewAnnouncementButton } from "./widgets/announcement-form.tsx";
