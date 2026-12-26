!include "MUI2.nsh"

Name "Sukun"
OutFile "../dist/Sukun-Setup.exe"
Unicode True
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\Sukun"
InstallDirRegKey HKCU "Software\Sukun" "InstallDir"
SetCompressor /SOLID lzma

!define MUI_ICON "..\assets\icons\sukun.ico"
!define MUI_UNICON "..\assets\icons\sukun.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Install Sukun"
!define MUI_WELCOMEPAGE_TEXT "Sukun quietly synchronizes your Windows Desktop Wallpaper, Lock Screen, and 60fps Idle Screen Saver with calming Quranic reflections in IndoPak script — 100% offline.$\r$\n$\r$\nClick Next to install."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Sukun.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch Sukun now"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Section "Sukun Application" SecMain
  nsExec::ExecToLog 'taskkill /F /IM Sukun.exe'

  SetOutPath "$INSTDIR"
  File "..\dist\payload\Sukun.exe"
  File "..\assets\icons\sukun.ico"

  SetOutPath "$INSTDIR\ui"
  File "..\dist\payload\ui\index.html"
  File "..\assets\icons\icon-256.png"

  SetOutPath "$INSTDIR\fonts"
  File "..\assets\fonts\IndoPakQuran.ttf"

  SetOutPath "$INSTDIR\scripts"
  File "..\src\windows\Set-LockScreen.ps1"

  WriteRegStr HKCU "Software\Sukun" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Sukun" '"$INSTDIR\Sukun.exe" --tray'

  WriteUninstaller "$INSTDIR\Uninstall-Sukun.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Sukun" "DisplayName" "Sukun"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Sukun" "UninstallString" '"$INSTDIR\Uninstall-Sukun.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Sukun" "DisplayIcon" "$INSTDIR\sukun.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Sukun" "Publisher" "Sukun"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Sukun" "DisplayVersion" "1.2.0"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Sukun" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Sukun" "NoRepair" 1

  CreateDirectory "$SMPROGRAMS\Sukun"
  CreateShortcut "$SMPROGRAMS\Sukun\Sukun.lnk" "$INSTDIR\Sukun.exe" "" "$INSTDIR\sukun.ico" 0
  CreateShortcut "$SMPROGRAMS\Sukun\Uninstall Sukun.lnk" "$INSTDIR\Uninstall-Sukun.exe" "" "$INSTDIR\sukun.ico" 0
  CreateShortcut "$DESKTOP\Sukun.lnk" "$INSTDIR\Sukun.exe" "" "$INSTDIR\sukun.ico" 0
SectionEnd

Section "Uninstall"
  nsExec::ExecToLog 'taskkill /F /IM Sukun.exe'
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Sukun"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Sukun"
  DeleteRegKey HKCU "Software\Sukun"

  Delete "$DESKTOP\Sukun.lnk"
  RMDir /r "$SMPROGRAMS\Sukun"
  RMDir /r "$INSTDIR"
SectionEnd
