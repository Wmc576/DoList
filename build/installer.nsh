; 安装器自定义逻辑
; 现名「智序」，历史用名「校园待办提醒」「待办提醒」「school-todo-reminder」；
; 升级时所有用名都必须匹配，否则会新旧双装、快捷方式指向旧版。

!macro customInit
  ; ---- HKCU（当前用户安装）----
  StrCpy $0 0
  hkcu_loop:
    EnumRegKey $1 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall" $0
    StrCmp $1 "" hkcu_done
    ReadRegStr $2 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\$1" "DisplayName"
    StrCmp $2 "智序" hkcu_match hkcu_check_old1
  hkcu_check_old1:
    StrCmp $2 "校园待办提醒" hkcu_match hkcu_check_old2
  hkcu_check_old2:
    StrCmp $2 "待办提醒" hkcu_match hkcu_next
  hkcu_match:
    ReadRegStr $3 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\$1" "UninstallString"
    StrCmp $3 "" hkcu_next
    ExecWait '$3 /S' $4
  hkcu_next:
    IntOp $0 $0 + 1
    Goto hkcu_loop
  hkcu_done:

  ; ---- HKLM（全机安装，需要管理员权限；无权限时枚举为空，自动跳过）----
  StrCpy $0 0
  hklm_loop:
    EnumRegKey $1 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall" $0
    StrCmp $1 "" hklm_done
    ReadRegStr $2 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\$1" "DisplayName"
    StrCmp $2 "智序" hklm_match hklm_check_old1
  hklm_check_old1:
    StrCmp $2 "校园待办提醒" hklm_match hklm_check_old2
  hklm_check_old2:
    StrCmp $2 "待办提醒" hklm_match hklm_next
  hklm_match:
    ReadRegStr $3 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\$1" "UninstallString"
    StrCmp $3 "" hklm_next
    ExecWait '$3 /S' $4
  hklm_next:
    IntOp $0 $0 + 1
    Goto hklm_loop
  hklm_done:
!macroend

!macro customInstall
  ; 清理历史名称留下的快捷方式与目录，统一指向新版可执行文件
  Delete "$DESKTOP\校园待办提醒.lnk"
  Delete "$DESKTOP\待办提醒.lnk"
  Delete "$DESKTOP\智序.lnk"
  RMDir /r "$LOCALAPPDATA\校园待办提醒"
  RMDir /r "$LOCALAPPDATA\待办提醒"
  CreateShortcut "$DESKTOP\智序.lnk" "$INSTDIR\智序.exe" "" "$INSTDIR\resources\assets\icon.ico" 0
!macroend

!macro customUnInstall
  Delete "$DESKTOP\智序.lnk"
  Delete "$DESKTOP\校园待办提醒.lnk"
  Delete "$DESKTOP\待办提醒.lnk"
!macroend
