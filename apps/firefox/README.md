# Kivo على Firefox

Kivo كـ fork من Firefox (قرار 19 أكتوبر 2026). الخطة في [docs/FIREFOX.md](../../docs/FIREFOX.md)، ونتايج التجارب في [docs/SPIKE_RESULTS.md](../../docs/SPIKE_RESULTS.md) (F1 لـ F9).

Firefox نفسه مش في الـ repo. الـ repo فيه **تعديلات Kivo بس**، والسكريبتات بتجيب Firefox بالنسخة اللي في `firefox.lock` وبتحطها عليه.

```text
apps/firefox/
├─ firefox.lock      الفرع (release) والـ revision والنسخة
├─ mozconfig         artifact build + branding بتاع Kivo
├─ branding/kivo/    الاسم والأيقونات (tools/make-branding.ps1 بيعمله)
├─ kivo/             كود Kivo جوه Firefox: بيتنسخ لـ browser/components/kivo
│  ├─ KivoTheme.sys.mjs   ثيم الـ profile على النوافذ (G1)
│  ├─ KivoData.sys.mjs    الـ host بتاع صفحة البداية: الرسايل والتحقق والحفظ (G2)
│  ├─ KivoProfiles.sys.mjs  اسم ولون وأفاتار Kivo في الـ profiles بتاعة Firefox (G3)
│  ├─ KivoTaskbar.sys.mjs  زرار taskbar لكل profile غير الأساسي زي Chrome، بالـ kite وصورته تحت شمال، والـ jump list (الـ workspaces، والـ profiles التانية، وموقع واحد لكل site بأيقونته، والـ tasks بأيقونات بترسم اللي بتفتحه) لكل زرار عن طريق Kivo.exe (tools/JumpList.cs)
│  ├─ KivoSimplePageChild.sys.mjs  وش صاحب الـ profile واسمه على صفحة Firefox البسيطة (بيشتغل في process الصفحة)
│  ├─ KivoProfileMenu.sys.mjs  زرار الـ profile بتاع Kivo وقايمته، مكان حساب Mozilla (G3، profile-menu.css)
│  ├─ KivoWorkspaces.sys.mjs  الـ workspaces لكل profile زي Edge، وزرارها وقايمتها (G4، workspaces.css)
│  ├─ KivoColorPicker.sys.mjs  منتقي الألوان الوحيد: قايمة الـ workspaces وأي <input type="color">، بقطّارة وأي صيغة لون (color-picker.css)
│  ├─ KivoSidebar.sys.mjs  أدوات الـ sidebar: أكتر من chatbot وأي موقع (sidebar-web.*)، و "Add a tool" والترتيب في Customize (sidebar-tools.*)، والأيقونات صف واحد (sidebar-main.css)
│  ├─ mascot/ و private/  أبطال Kivo مكان التعلب (docs/MASCOT.md)، وصفحة النافذة الخاصة
│  ├─ characters/         أيقونة شخصية الـ profile (tools/make-characters.ps1 بيعملها)
│  ├─ profiles/           شكل Kivo لصفحات الـ profiles (G3)
│  └─ home/               Kivo Home: extension مدمجة، وملفاتها build بتاع web/ui (sync بيبنيه)
├─ patches/          تعديلات على ملفات Firefox نفسها، patch لكل ملف (tools/export.ps1 بيعمله)
└─ tools/            sync، و mach، و package، و make-branding، و make-characters، و export
```

## أول مرة

1. **MozillaBuild** في `C:\mozilla-build`: الـ installer من `https://ftp.mozilla.org/pub/mozilla/libraries/win32/MozillaBuildSetup-Latest.exe` (متوقّع من Mozilla Corporation). بيتثبت من غير admin:

   ```powershell
   $env:__COMPAT_LAYER = 'RunAsInvoker'
   Start-Process MozillaBuildSetup-Latest.exe -ArgumentList '/S' -Wait
   ```

2. **الكود والأدوات** في `C:\kivo-src` (NTFS؛ D عليه exFAT). `KIVO_SRC` بيغيّر المكان:

   ```powershell
   .\apps\firefox\tools\sync.ps1                # Firefox بالنسخة اللي في الـ lock، و mach bootstrap أول مرة
   .\apps\firefox\tools\mach.ps1 build          # أول build: 10 لـ 17 دقيقة
   .\apps\firefox\tools\package.ps1             # C:\kivo-src\out\Kivo و Kivo-<version>-win64.zip
   ```

## الشغل اليومي

- **تعديل ملف موجود (JS أو CSS)**: مفيش build. ملفات الـ build المحلي symlinks لكود Firefox، فـ `sync.ps1` (7 ثواني) وافتح Kivo تاني. ده لكود Kivo (`apps/firefox/kivo`) ولملفات Firefox نفسها.
- **ملف جديد أو تعديل `jar.mn` أو `moz.build`**: `.\apps\firefox\tools\mach.ps1 build faster` (دقيقتين). `mach build <فولدر>` بيتجاهل `browser/components/kivo`.
- **صفحة البداية (Kivo Home)**: `sync.ps1` بيبني `web/ui` (`pnpm`) وبيحطه في الـ extension. وأسامي ملفاتها بتتغير مع أي تعديل في كودها، فلازم `mach.ps1 build faster` قبل `package.ps1`، وإلا الملف الجديد مابيدخلش النسخة والصفحة بتطلع فاضية. الـ extensions المدمجة **مابتشتغلش في الـ build المحلي** (ولا بتاعة Firefox نفسه): ملفاتها symlinks، و process الـ extensions مابيقراهاش. فتتجرب على نسخة متغلفة: `package.ps1 -Destination C:\kivo-spike\pkg-test` (لو Kivo مفتوح من `out`)، وبعدين `node apps\firefox\tools\home-check.mjs --kivo C:\kivo-spike\pkg-test\Kivo\Kivo.exe --out <فولدر> --preset space` (24 اختبار، وصور للصفحة والنافذة).
- **Appearance وقوالب الهوم**: `node apps\firefox\tools\home-presets-check.mjs --kivo <Kivo.exe متغلف> --out <فولدر>` بيختبر Save وCancel على الـ bridge الحقيقي، وحفظ الهوم الأصلية، وحفظ وتسمية وحذف preset شخصية، وChrome style وUndo وأبعاد الصفحة، على profile مؤقت. اختبارات التحقق والتراجع عند فشل الكتابة: `node --test apps/firefox/tools/appearance.test.mjs`.
- **الـ profiles (G3)**: `node apps\firefox\tools\profiles-check.mjs --kivo <Kivo.exe متغلف> --out <فولدر>`. بيشغّل Kivo بهوية اختبار (`KivoTest`، بياناتها في `%APPDATA%\KivoTest` وبتتمسح كل مرة)، من غير `-profile`، لأن الـ profiles بتاعة Firefox مابتشتغلش غير مع profile متسجل في `profiles.ini`. وبيفتح profile تاني بنفس كود Firefox، وبيقفله في الآخر.
- **G5**: `node apps\firefox\tools\pages-check.mjs --kivo <Kivo.exe متغلف> --out <فولدر>`. شكل الإعدادات والقوايم، و Ctrl+J، وصفحات History و Downloads بتاعة Kivo بالبيانات والمسح، وصور.
- **التحميلات بعد القفل**: `node apps\firefox\tools\downloads-check.mjs --kivo <Kivo.exe متغلف> --out <فولدر>`. تحميلات حقيقية من سيرفر محلي، وبعدين Kivo بيتقفل ويتفتح، وصفحة Downloads بتعرضها بحالتها (خلص، واتمسح، وفشل، ومحظور). وكل زرار على تحميل قديم، والمسح بيفضل بعد القفل. فتح الملف والفولدر متبدلين بواحد بيسجل، فمفيش برنامج ولا نافذة بتظهر.
- **widgets الشغل اليومي**: `node apps\firefox\tools\widgets-check.mjs --kivo <Kivo.exe متغلف> --out <فولدر>`. كمّل من مكانك (تابات بتتقفل من سيرفر محلي وبترجع من الـ widget، في نفس التاب أو تاب جديد)، وفولدر bookmarks تجريبي، وقايمة المهام والتحقق منها، والـ workspaces والتحميلات، والطقس والعملات والأخبار من نفس السيرفر (prefs `kivo.widgets.weatherUrl` و `kivo.widgets.ratesUrls`)، ووضوح "New workspace" في workspace فاتحة وغامقة، وصور.
- **Kivo يومي**: `node apps\firefox\tools\daily-check.mjs --kivo <Kivo.exe متغلف> --out <فولدر>`. لينك من برنامج تاني (بمحرك وهمي جنب نسخة من `Kivo.exe`، فمفيش Kivo حقيقي بيفتح)، و "Make Default"، وشريط القوايم (Alt) بارتفاع 32px، والتاب المختار في النافذة اللي مش active، وتنبيه التحديث، و Widevine، والـ Sync الاختياري.
- **التحديثات (G6)**: `node apps\firefox\tools\updates-check.mjs --kivo <Kivo.exe متغلف> --out <فولدر>`. `Kivo.exe` بمفتاح تجربة ومحرك وهمي (التركيب، والـ zip المتلعّب فيه، والنسخة الأقدم، و Kivo مفتوح، و `--kivo-restart`)، و Kivo headless بيحمّل من سيرفر محلي. Kivo المتثبت وفولدر تحديثاته مابيتلمسوش (`kivo-bidi` بيحط `kivo.update.url` فاضي و `KIVO_UPDATES_DIR` مؤقت لكل الاختبارات).
- **Safe Browsing**: `node apps\firefox\tools\safebrowsing-check.mjs --kivo <Kivo.exe متغلف> --out <فولدر>`. على الإنترنت بجد: النسخة فيها مفتاح، و Google بتقبله وبتبعت القوايم، وصفحات الاختبار بتاعة Google (`testsafebrowsing.appspot.com`) بتتحجب، وصفحة الحجب بتقول إن التحذير من Google Safe Browsing، وموقع عادي بيفتح. المفتاح نفسه مابيتطبعش.
- **الـ workspaces (G4)**: `node apps\firefox\tools\workspaces-check.mjs --kivo <Kivo.exe متغلف> --out <فولدر>`. بيفتح Kivo كذا مرة على profiles مؤقتة (بتتمسح في الآخر)، عشان يتأكد إن التابات بترجع بعد ما Kivo يتقفل (`kivo-bidi` بيقفله زي الولد، `quit()`)، وإن الـ workspaces بترجع من `workspaces.json.bak` لو الملف اتصفّر زي ما بيحصل لما الجهاز يقفل فجأة، وإن crash بيرجّع Firefox لـ session أقدم مابيرجّعش تابات الـ workspace القديمة (التشغيلة دي بـ `remote.prefs.recommended: false`، عشان الـ remote agent بيقفل ترجيع الـ session بعد crash). وبيصوّر القايمة مترسومة من الـ layout بتاعها (`PANEL_SHOT`).
- **الـ taskbar**: `node apps\firefox\tools\taskbar-check.mjs --kivo <Kivo.exe متغلف> --out <فولدر>`. على نافذة Windows مخفية: الأيقونات الحقيقية والشارة تحت شمال في 16 و 32، والـ AppUserModelID بتاع الـ profile وأمر الـ pin (`Kivo.exe -profile`) وأيقونته واسمه، والـ profile الأساسي على زرار Kivo نفسه. وشخصية الـ profile (ولد أو بنت): أيقونة النافذة، واختصارات تجربة في فولدر مؤقت بتتغير وبترجع، واختصارات غيرها مابتتلمسش. واختصار النوافذ الخاصة في نفس الفولدر: بيتعمل مرة، واللي اتمسح مابيرجعش، وبتاع Firefox المكسور بيتصلّح، وبتاع install تاني مابيتلمسش. وسطور الـ jump list (الـ workspaces بأيقوناتها، والـ profiles التانية بصورها، والمواقع واحد لكل site بأيقونته حتى لو SVG أو بأول حرف لو مالهوش، والـ tasks بأيقوناتها، والنوافذ الخاصة، واللي اتشال من القايمة، وصور 16 و 32 لكل أيقونة)، و `Kivo.exe` بيكتبها لزرار الـ package المتجرَّب (مش `Kivo.Browser` بتاع المتثبت) وبيمسحها في الآخر، و `--kivo-workspace` بيفتح الـ workspace أو بيروح لنافذتها. اللي Windows بيرسمه على الـ taskbar نفسه مابيتختبرش هنا: بيتشاف بالعين.
- **ولد ولا بنت**: `node apps\firefox\tools\character-check.mjs --kivo <Kivo.exe متغلف> --out <فولدر>`. الاختيار من الصفحة الحقيقية على profiles مؤقتة: الترحيب، وصفحة مفتوحة على `#customize` والترحيب لسه ماخلصش، و Make it yours بالمعاينة و Cancel و Save، والاختبار بيقرا `profile.json` نفسه.
- **أدوات الـ sidebar**: `node apps\firefox\tools\sidebar-check.mjs --kivo <Kivo.exe متغلف> --out <فولدر>`. لستة Customize وقايمة Add، وأكتر من chatbot (أول واحد بتاع Firefox والباقي panels بتاعة Kivo)، والترتيب بالسحب والأسهم، وأي موقع (الاسم واللوجو من صفحته، على سيرفر محلي بيشغّله الاختبار)، والرجوع لنفس المحادثة، والنوافذ التانية، وبعد ما Kivo يتقفل ويتفتح. الـ proxy على port مقفول (127.0.0.1 مابيعدّيش عليه)، فمفيش طلب بيوصل لأي chatbot، والاختبار بيشوف الطلب نفسه (`http-on-opening-request`).
- **زي Chrome**: `node apps\firefox\tools\find-check.mjs --kivo <Kivo.exe متغلف> --out <فولدر>`. Ctrl+Shift+N و Ctrl+Shift+P بمفاتيح بجد، وصندوق البحث في الصفحة (Ctrl+F) فوق في الركن بالعدد `1/4` و `0/0`، وصف الاختيارات من زرار `⋯` (بكليك ماوس بجد)، والتظليل، وصور فاتح وغامق. مش على الـ build المحلي: الجهاز عليه policy بتاعة Firefox بتقفل النافذة الخاصة.
- **منتقي الألوان**: `node apps\firefox\tools\color-check.mjs --kivo <Kivo.exe متغلف> --out <فولدر>`. بكليك ماوس ومفاتيح بجد: `<input type="color">` في صفحة، وكل دواير الألوان في Kivo Home ("Make it yours" وإعدادات الـ widget)، وقايمة الـ workspaces، كلهم بيفتحوا نفس المنتقي. والسحب والدرجات، واللصق من الـ clipboard بـ 17 صيغة (hex و rgb و hsl و hwb و oklch و lab و color() والأسامي)، والكتابة، و Enter و Escape، والقطّارة من الصفحة ومن شريط Kivo. منتقي Windows متبدّل بواحد وهمي بيعد، فلو حاجة فتحته الاختبار بيفشل ومفيش نافذة بتظهر. وصور: المنتقي على صفحة وفي Kivo Home وفي الـ workspaces مترسومين من الـ layout، والقطّارة، و `picker-real.png` رسم حقيقي من Firefox للمنتقي جوه النافذة.
- **أماكن الأبطال**: `node apps\firefox\tools\mascot-review.mjs --kivo <Kivo.exe متغلف> --out <فولدر>` بيصوّر كل مكان فيه طفل مكان التعلب، جوه النافذة.
- **بعد كل نسخة Firefox جديدة**: `node apps\firefox\tools\fox-scan.mjs --kivo <Kivo.exe>` بيدوّر على تعلب Firefox أو شعاره في القايمة الرئيسية وقايمة الحساب والإعدادات، وبيجرد كل صورة تعلب في الـ build إن ليها `override`. أي صورة جديدة تتضاف في الحالة المناسبة في `kivo/jar.mn` وفي [docs/MASCOT.md](../../docs/MASCOT.md) (خريطة أماكن التعلب، عشان شخصية Kivo).
- **صورة للواجهة من غير ما نافذة تظهر**: `node apps\firefox\tools\shot.mjs --kivo C:\kivo-src\firefox\obj-kivo\dist\bin\firefox.exe --out shot.png --preset candy --preset space` (العوالم بأسمائها، و `--scale 2` للتفاصيل).
- **تشغيل الـ build**: `.\apps\firefox\tools\mach.ps1 run`. ماتفتحش `obj-kivo\dist\bin\firefox.exe` بدبل كليك: ملفاته symlinks لفولدر الكود، والـ sandbox بيعلّق التابات (`mach run` بيظبط ده). نسخة `package.ps1` مالهاش المشكلة دي.
- **تعديل ملف من Firefox نفسه**: عدّله في `C:\kivo-src\firefox`، وبعدين `.\apps\firefox\tools\export.ps1` يطلّعه patch.
- **من غير C++**: أي تعديل C++ بيلغي الـ artifact build. لازم يتناقش الأول.

## نسخة Firefox جديدة (كل 4 أسابيع)

Kivo بيقول لوحده لما فيه Firefox أحدث (تنبيه فوق الصفحة، `KivoShell.sys.mjs`). والتحديث كله أمر واحد:

```powershell
.\apps\firefox\tools\update.ps1          # sync -Update، و mach build، و package، و install. -Check بيقول بس
```

أو خطوة خطوة:

```powershell
.\apps\firefox\tools\sync.ps1 -Update   # الـ lock على tag آخر Firefox نزل (مش آخر commit في release)، وبيطبّق الـ patches
.\apps\firefox\tools\make-branding.ps1  # لو branding/unofficial بتاع Firefox اتغير
.\apps\firefox\tools\mach.ps1 build
```

لو patch مااتطبقش، صلّح الملف في `C:\kivo-src\firefox` وشغّل `export.ps1`.

## الـ package

`package.ps1` بيعمل `mach package`، وبعدين:

- **هوية Kivo (G3)**: `firefox.exe` بيبقى `kivo-browser.exe` (المحرك)، و `Kivo.exe` launcher صغير (`tools/Launcher.cs`، بيتبني بـ `csc` بتاع .NET Framework اللي في Windows) بيشغّله بـ `-app browser\application.ini`. الـ ini ده بيتكتب وقت الـ package: `Vendor=Kivo` و `Name=Kivo` و `Profile=Kivo`، فالبيانات في `%APPDATA%\Kivo` والـ policies من `Software\Policies\Mozilla\Kivo` بس. المحرك بيحفظ `XUL_APP_FILE` للـ restart، فالـ restart بيفضل Kivo. والـ profile التاني بيتفتح في process جديد من غير `-app` (`launchInstance` بتاع Firefox)، فـ `Kivo.exe` بيحط `KIVO_APP_FILE`، و `KivoProfiles.sys.mjs` بيبعته `-app`.
- **`BuildID` جديد لكل package** (التوقيت بالـ UTC): الـ artifact build بيدّي نفس الـ BuildID كل مرة، و Firefox مابيمسحش الـ startup cache بتاع الـ profile غير لما النسخة أو الـ BuildID يتغيروا. من غيره، Kivo بعد التثبيت كان بيشغّل الـ `.sys.mjs` القديمة من الـ cache (20 أكتوبر: لون الهيدر الثابت كان بيترفض كأنه مش موجود).
- أيقونات المحرك كلها بتتبدل بأيقونة Kivo (`tools/ExeIcon.cs`)، ومنه أيقونة النافذة والـ taskbar. و `Kivo.exe` بيتبني بنفس الأيقونة. ما عدا `IDI_PBMODE` (أيقونة النافذة الخاصة): مالك لابس hood بنفسجي، من `pbmode.ico` (`make-branding.ps1 -PrivateIcon`، و `docs/art/app-icon/2026-11-18`).
- بيشيل `crashreporter.exe`، و `pingsender.exe`، و `default-browser-agent.exe`، والـ updater و maintenance service، و `private_browsing.exe`. فاختصار النوافذ الخاصة اللي Firefox بيعمله في Start كان بيشاور على ملف مش موجود، و Windows بيرسم زرارها في الـ taskbar منه، فكان فاضي. دلوقتي Firefox مابيعملوش (`browser.privacySegmentation.createdShortcut`)، و `Kivo.exe` بيظبطه على `Kivo.exe -private-window` بأيقونة `IDI_PBMODE` (`KivoTaskbar.sys.mjs` و `Shortcut.cs`): بيصلّح القديم، وبيعمله مرة واحدة لو مش موجود، و `uninstall.ps1` بيشيله.
- `distribution\policies.json`: `DisableAppUpdate`، و `DisableTelemetry`، و `DisableFirefoxStudies`، و `DisableDefaultBrowserAgent`، و `UserMessaging.FirefoxLabs`. حساب Mozilla مش مقفول: الـ Sync اختياري لكل profile من قايمة Kivo.

## التثبيت

```powershell
.\apps\firefox\tools\install.ps1 -Build C:\kivo-src\out\Kivo -ViaExplorer
```

- للمستخدم ده بس ومن غير admin: `%LOCALAPPDATA%\Programs\Kivo`، واختصار في Start بـ AppUserModelID `Kivo.Browser`، و Kivo في Apps & features (`uninstall.ps1`، بيسيب `%APPDATA%\Kivo`). و `HKCU\Software\Mozilla\Kivo\TaskBarIDs` بيخلي المحرك ياخد نفس الـ AppUserModelID، فالنوافذ بتتجمع تحت الاختصار.
- Kivo بيتسجّل كمتصفح (`KivoURL` و `KivoHTML` و `KivoPDF`، و `StartMenuInternet\Kivo`، و `RegisteredApplications`)، فبيظهر في Settings > Default apps، و "Make Default" في إعدادات Kivo بيفتح صفحته هناك. و `uninstall.ps1` بيشيل التسجيل.
- `-ViaExplorer`: Claude desktop متغلف MSIX، فأي كتابة منه في AppData أو HKCU بتروح فولدر تاني بتاعه. السكريبت بيشغّل نفسه من explorer (اختصار في `C:\kivo-src`) عشان التثبيت يبقى حقيقي، وبيستنى النتيجة في `C:\kivo-src\install.log`. من terminal عادي مش محتاجه.
- لازم Kivo يكون مقفول.

## الـ release والتحديث التلقائي (G6)

```powershell
.\apps\firefox\tools\release.ps1             # بيوقّع ويجهّز في C:\kivo-src\out\release من غير نشر
.\apps\firefox\tools\release.ps1 -Publish    # الـ repo العام amuslimdev/kivo-browser والـ release
```

- `Kivo.exe` بيتبني بـ `tools/build-launcher.ps1` (`Launcher.cs` و `Updater.cs`، و `JumpList.cs` و `Shortcut.cs` للـ jump list، والمفتاح العام `release-key.pub.xml` جواه). المفتاح الخاص في `%USERPROFILE%\.kivo-release` (أو `KIVO_RELEASE_KEY`)، ومايدخلش الـ repo أبدًا.
- Kivo بيقرا `kivo.update.url` (آخر release) كل 6 ساعات، وبينزّل في `%LOCALAPPDATA%\Kivo\updates`، و `Kivo.exe` بيركّب وهو بيفتح، و `update.log` في نفس الفولدر بيقول اللي حصل.
- الـ repo العام فيه `public/README.md` و `public/LICENSE` فوق، و `apps/firefox` من نفس الـ commit. و `-Publish` بيرفض لو `apps/firefox` فيه تعديلات مش متسجلة.
- **مفتاح Safe Browsing**: مفتاح Kivo من Google Cloud، مقفول على Safe Browsing API بس. الـ `mozconfig` بيقراه وقت البناء من `%USERPROFILE%\.kivo-release\safebrowsing.key` (أو `KIVO_SAFEBROWSING_KEYFILE`)، وفي GitHub Actions الـ workflow بيكتب الملف ده من secret `KIVO_SAFEBROWSING_KEY`. من غيره Kivo بيتبني عادي من غير Safe Browsing، و `package.ps1` بيقول كده، و `release.ps1 -Publish` بيرفض. المفتاح بيبقى جوه البرنامج (`AppConstants` في `omni.ja`)، زي مفتاح Mozilla جوه Firefox، بس عمره ما بيدخل الـ repo.

## الماك (5 ديسمبر 2026)

نفس كود Kivo ونفس `firefox.lock` و `patches/`، بسكريبتات في `tools/mac` (bash). سكريبتات Windows زي ما هي. النسخة للجهاز ده بس: Intel، وتوقيع محلي (ad-hoc) من غير حساب Apple، ومن غير تحديث تلقائي.

- **أول مرة**: Python 3.10 أو أحدث (python.org؛ بتاع macOS 3.9)، و Xcode. الكود والأدوات في `~/kivo-src` على APFS، لأن الـ repo على exFAT ومافيهوش symlinks (`KIVO_SRC` بيغيّر المكان).

  ```bash
  apps/firefox/tools/mac/sync.sh       # Firefox بالنسخة اللي في الـ lock، و mach bootstrap أول مرة، و web/ui
  apps/firefox/tools/mac/mach.sh build
  apps/firefox/tools/mac/package.sh    # ~/kivo-src/out/Kivo.app
  apps/firefox/tools/mac/install.sh    # /Applications/Kivo.app (Kivo لازم يكون مقفول)
  ```

- **Firefox جديد**: `apps/firefox/tools/mac/update.sh` (sync --update و build و package و install). و `--no-update` بعد تعديل في كود Kivo.
- **web/ui**: بيتبني من نسخة في `~/kivo-src/web`، عشان `node_modules` اللي في الـ repo بتاعة Windows. و node من الـ bootstrap، و pnpm بنسخة `web/package.json`.
- **الأيقونة**: `swift apps/firefox/tools/mac/make-icons.swift` بيعمل `branding/kivo-mac` (مالك على مربع macOS المدوّر، `firefox.icns` و `Assets.car`)، و `sync.sh` بيحطهم في `branding/kivo`. macOS 26 بيحط أي أيقونة مش بالشكل ده جوه مربع رمادي.
- **هوية Kivo**: `Contents/MacOS/Kivo` (`tools/mac/launcher.c`) هو الـ executable بتاع الـ bundle: بيحط `XUL_APP_FILE` على `Resources/browser/application.ini` بتاع Kivo ويبقى هو المحرك (`firefox`) بـ `execv`. البيانات في `~/Library/Application Support/Kivo`، والـ bundle id `org.mozilla.kivo` من الـ branding.
- **Safe Browsing**: الـ `mozconfig` بيقرا `~/.kivo-release/safebrowsing.key`، و `package.sh` بيقول on أو off.
- **اللي على Windows بس**: الـ taskbar والـ jump list (`KivoTaskbar` بيقف لوحده)، و "Make Default" بالـ registry (على الماك بتاع Firefox، و macOS بيسأل)، وتحديثات الـ release (zip و `Kivo.exe`).

## Kivo على حساب Mozilla (6 ديسمبر 2026)

engine اسمه `kivo` جوه Firefox Sync (`kivo/KivoSync.sys.mjs`، والبيانات في `kivo/KivoSyncData.sys.mjs`، و patch على `services/sync/modules/service.sys.mjs` بيسجله). شغال لوحده مع الـ Sync، ومالوش checkbox.

- **profile واحد داخل بالحساب بيعمل sync لكل الـ profiles**: الشكل (الثيم والأفاتار والخلفية)، و Kivo Home (`widgets.json` و `start.json` و `home-presets.json`)، والـ sidebar، والـ workspaces بتاباتها. profile موجود على جهاز ومش على التاني بيتعمل هناك، ومابيتمسحش أبدًا. البوكماركس والباسوردات والسجل بتاعة الـ profiles التانية مش معاه (كانوا هيتلخبطوا مع بتوع الحساب).
- **profile مش مفتوح**: اللي جاي له بيستنى في `kivo/sync-inbox.json` بتاعه لحد ما يفتح. وتغييراته بتطلع لما الـ profile اللي داخل بالحساب يفتح.
- **امتى**: بعد التشغيل بـ 5 ثواني، وبعد أي تغيير بـ 20 ثانية، وقبل القفل (لحد 6 ثواني)، وكل sync عادي.
- **دايمًا شغال**: Firefox بيقفل أي engine مش في `meta/global` بتاع الحساب على إنه "اتقفل من جهاز تاني"، فأول sync على حساب قديم كان بيكتب `services.sync.engine.kivo=false` ومابيرجعش. `KivoSyncData` بيرجّعه عند التشغيل وقبل كل sync (`weave:service:sync:start`)، وبيعلّمه `engineStatusChanged.kivo` زي ما الإعدادات بتعمل، فـ Firefox بيضيفه للحساب.
- **في قايمة الـ profile**: Sync now بيفضل في القايمة، وبيقول "Syncing…"، وبعدين "All synced, just now"، أو إنه ماتمّش ولّا إنك offline. ولما تفتحها بتقول آخر sync امتى.
- **اختبار من غير سيرفر**: `node apps/firefox/tools/sync-check.mjs <Kivo متغلف>` (19 اختبار، منهم الـ engine يفضل شغال مع حساب قديم). الـ sync الحقيقي محتاج الحساب على الجهازين.

## الرخصة

Firefox تحت MPL-2.0. أي ملف من Firefox بنعدّله (`patches/`، و `branding/kivo` اللي أصله `branding/unofficial`) لازم كوده يبقى متاح للي بياخد Kivo لما نوزّعه. واسم Firefox وشعاره trademarks، فمايظهروش في Kivo.
