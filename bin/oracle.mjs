#!/usr/bin/env node
// Entry point for the `oracle` command. Node >= 22.18 runs the TypeScript sources directly
// (type stripping), so there is no build step.
import { main } from "../src/cli.ts";

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
    process.exit(1);
  }
);
