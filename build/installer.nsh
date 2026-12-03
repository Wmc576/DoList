!macro customInit
  ; 更新安装时，自动枚举并静默卸载本机已安装的旧版本
  ; 遍历 HKCU 卸载注册表
  StrCpy $0 0
  hkcu_loop:
    EnumRegKey $1 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall" $0
    StrCmp $1 "" hkcu_done
    ReadRegStr $2 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\$1" "DisplayName"
    StrCmp $2 "校园待办提醒" 0 hkcu_next
    ReadRegStr $3 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\$1" "UninstallString"
    StrCmp $3 "" hkcu_next
    ExecWait '$3 /S' $4
    hkcu_next:
    IntOp $0 $0 + 1
    Goto hkcu_loop
  hkcu_done:

  ; 遍历 HKLM（需管理员权限，失败时忽略）
  StrCpy $0 0
  hklm_loop:
    EnumRegKey $1 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall" $0
    StrCmp $1 "" hklm_done
    ReadRegStr $2 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\$1" "DisplayName"
    StrCmp $2 "校园待办提醒" 0 hklm_next
    ReadRegStr $3 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\$1" "UninstallString"
    StrCmp $3 "" hklm_next
    ExecWait '$3 /S' $4
    hklm_next:
    IntOp $0 $0 + 1
    Goto hklm_loop
  hklm_done:
!macroend

!macro customInstall
  ; 删除旧名称/旧图标缓存对应的快捷方式，强制使用新的橙色图标文件
  Delete "$DESKTOP\校园待办提醒.lnk"
  Delete "$DESKTOP\待办提醒.lnk"
  CreateShortcut "$DESKTOP\待办提醒.lnk" "$INSTDIR\校园待办提醒.exe" "" "$INSTDIR\resources\assets\icon.ico" 0
!macroend

!macro customUnInstall
  Delete "$DESKTOP\校园待办提醒.lnk"
  Delete "$DESKTOP\待办提醒.lnk"
!macroend
