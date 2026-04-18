// src/main.ts
//
// Entry point for __APP_SCOPE__/__APP_NAME__.
//
// Keep main() a thin shell: parse args, call into exported functions, print
// output. All logic lives in separate, testable exported functions — main()
// itself is nearly impossible to unit-test and shouldn't need to be.

const main = (): void => {
  process.stdout.write('__APP_NAME__ starting\n')
}

main()
