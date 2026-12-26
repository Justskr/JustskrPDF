; JustskrPDF 自定义 NSIS 脚本
; 目标：无论交互式安装还是静默安装，都在桌面创建快捷方式；卸载时一并删除。
; electron-builder 内置的桌面快捷方式受页面变量控制，静默安装时不会创建，
; 因此通过 customInstall / customUnInstall 钩子显式保证。

!macro customInstall
  CreateShortCut "$DESKTOP\${SHORTCUT_NAME}.lnk" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
  ClearErrors
  WinShell::SetLnkAUMI "$DESKTOP\${SHORTCUT_NAME}.lnk" "${APP_ID}"
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
!macroend

!macro customUnInstall
  Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
!macroend
