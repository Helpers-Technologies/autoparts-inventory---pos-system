; Custom NSIS hooks for PartFlow 11.0 (DarTech)
; Automatically creates the "الدعم الفني لـ PartFlow" shortcuts folder containing:
;   1. التحكم عن بعد AnyDesk
;   2. التحكم عن بعد RustDesk
;   3. التحكم عن بعد TeamViewer
;   4. الدعم الفني لـ PartFlow (WhatsApp Support)
;   5. PartFlow on the Web (https://try-partflow.dartecheg.com)

!macro customInstall
  StrCpy $0 "$DESKTOP\الدعم الفني لـ PartFlow"
  CreateDirectory "$0"

  ; 1. AnyDesk (official untouched portable binary)
  IfFileExists "$INSTDIR\resources\support\AnyDesk.exe" 0 +2
    CreateShortCut "$0\التحكم عن بعد AnyDesk.lnk" "$INSTDIR\resources\support\AnyDesk.exe" "" "$INSTDIR\resources\support\AnyDesk.exe" 0

  ; 2. RustDesk (official untouched portable binary)
  IfFileExists "$INSTDIR\resources\support\rustdesk.exe" 0 +2
    CreateShortCut "$0\التحكم عن بعد RustDesk.lnk" "$INSTDIR\resources\support\rustdesk.exe" "" "$INSTDIR\resources\support\rustdesk.exe" 0

  ; 3. TeamViewer QuickSupport (official untouched portable binary)
  IfFileExists "$INSTDIR\resources\support\TeamViewerQS.exe" 0 +2
    CreateShortCut "$0\التحكم عن بعد TeamViewer.lnk" "$INSTDIR\resources\support\TeamViewerQS.exe" "" "$INSTDIR\resources\support\TeamViewerQS.exe" 0

  ; 4. DarTech WhatsApp Support (.url shortcut)
  WriteINIStr "$0\الدعم الفني لـ PartFlow.url" "InternetShortcut" "URL" "https://wa.me/201118445625?text=%D8%A7%D9%84%D8%B3%D9%84%D8%A7%D9%85%20%D8%B9%D9%84%D9%8A%D9%83%D9%85%20-%20%D8%B7%D9%84%D8%A8%20%D8%AF%D8%B9%D9%85%20%D9%81%D9%86%D9%8A%20%D9%84%D9%86%D8%B8%D8%A7%D9%85%20PartFlow"
  WriteINIStr "$0\الدعم الفني لـ PartFlow.url" "InternetShortcut" "IconFile" "$INSTDIR\resources\icon.ico"
  WriteINIStr "$0\الدعم الفني لـ PartFlow.url" "InternetShortcut" "IconIndex" "0"

  ; 5. PartFlow on the Web (.url shortcut)
  WriteINIStr "$0\PartFlow on the Web.url" "InternetShortcut" "URL" "https://try-partflow.dartecheg.com"
  WriteINIStr "$0\PartFlow on the Web.url" "InternetShortcut" "IconFile" "$INSTDIR\resources\icon.ico"
  WriteINIStr "$0\PartFlow on the Web.url" "InternetShortcut" "IconIndex" "0"
!macroend

!macro customUnInstall
  StrCpy $0 "$DESKTOP\الدعم الفني لـ PartFlow"
  Delete "$0\التحكم عن بعد AnyDesk.lnk"
  Delete "$0\التحكم عن بعد RustDesk.lnk"
  Delete "$0\التحكم عن بعد TeamViewer.lnk"
  Delete "$0\الدعم الفني لـ PartFlow.url"
  Delete "$0\PartFlow on the Web.url"
  RMDir "$0"
!macroend
