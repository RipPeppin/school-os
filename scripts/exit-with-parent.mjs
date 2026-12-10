// Exits this process when the one that started it is gone. On Windows, killing a parent leaves its children
// running, so `pnpm dev:agent` imports this, and preloads it (`node --import`) into the server it starts.
const parent = process.ppid;
setInterval(() => {
  try {
    process.kill(parent, 0);
  } catch {
    process.exit(0);
  }
}, 2000).unref();
