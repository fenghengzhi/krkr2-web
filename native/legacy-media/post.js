// One process invocation per dedicated Worker. EXITSTATUS is Emscripten's
// actual C exit status, including exit() paths caught internally by callMain.
Module['runLegacy'] = function(args) {
  // This CLI is embedded. Emscripten's Node shell normally assigns the
  // CLI status to process.exitCode even with EXIT_RUNTIME=0. Use the
  // Worker's throw-only hook for this synchronous call. callMain still
  // handles ExitStatus and propagates other exceptions to the caller.
  var hostQuit = quit_;
  if (ENVIRONMENT_IS_NODE) quit_ = function(status, exception) { throw exception; };
  try {
    var result = callMain(args);
    return typeof result === 'number' ? result : EXITSTATUS;
  } finally {
    quit_ = hostQuit;
  }
};
