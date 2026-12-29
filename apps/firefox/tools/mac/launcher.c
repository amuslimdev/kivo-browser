// Kivo.app/Contents/MacOS/Kivo: نسخة الماك من Kivo.exe (Launcher.cs).
//
// المحرك (firefox، جنبه) جاي من الـ artifact build بهوية Firefox متبنية جواه، وبياخد هوية تانية من XUL_APP_FILE
// أو "-app <application.ini>" بس (nsBrowserApp.cpp). فالـ Info.plist بيشغّل ده، وده بيحط XUL_APP_FILE على
// Resources/browser/application.ini بتاع Kivo (package.sh) ويبقى هو المحرك بـ execv: نفس الـ process، فالـ Dock
// و macOS شايفينه Kivo.app. البيانات في ~/Library/Application Support/Kivo، مش في بتاعة Firefox.
//
// المحرك بيفضّي XUL_APP_FILE بعد ما يقراه، و profile تاني بيتفتح بالمحرك نفسه (XREExeF) من غير الـ launcher، فكان
// هيفتح بهوية Firefox. فده بيحط KIVO_APP_FILE زي Kivo.exe، و KivoProfiles بيبعته "-app <ini>". ولو "-app <ini>" جه
// هنا (حد فتح الـ launcher بيه) بيتشال: Firefox مابيقراش -app لما XUL_APP_FILE موجود، فكان هيفتحه كلينك.

#include <libgen.h>
#include <limits.h>
#include <mach-o/dyld.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

int main(int argc, char **argv) {
  char exe[PATH_MAX], real[PATH_MAX], dir[PATH_MAX], engine[PATH_MAX], ini[PATH_MAX], iniReal[PATH_MAX];
  uint32_t size = sizeof exe;
  if (_NSGetExecutablePath(exe, &size) != 0 || !realpath(exe, real)) {
    fprintf(stderr, "Kivo: can't find my own path\n");
    return 1;
  }
  strncpy(dir, dirname(real), sizeof dir - 1);
  dir[sizeof dir - 1] = 0;
  snprintf(engine, sizeof engine, "%s/firefox", dir);
  snprintf(ini, sizeof ini, "%s/../Resources/browser/application.ini", dir);
  if (!realpath(ini, iniReal)) {
    perror("Kivo: application.ini");
    return 1;
  }
  setenv("XUL_APP_FILE", iniReal, 1);
  setenv("KIVO_APP_FILE", iniReal, 1);

  int skip = argc > 2 && (strcmp(argv[1], "-app") == 0 || strcmp(argv[1], "--app") == 0) ? 2 : 0;
  char **args = calloc((size_t)argc + 1, sizeof *args);
  if (!args) {
    return 1;
  }
  int n = 0;
  args[n++] = engine;
  for (int i = 1 + skip; i < argc; i++) {
    args[n++] = argv[i];
  }
  args[n] = NULL;
  execv(engine, args);
  perror("Kivo: can't start the engine");
  return 1;
}
