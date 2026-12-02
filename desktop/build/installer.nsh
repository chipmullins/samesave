; Extra steps for the Windows uninstaller. electron-builder picks this file up
; automatically (build/installer.nsh) and runs customUnInstall while uninstalling.
;
; Never touches game saves: they live in the games' own folders.
; (Deleting SameSave's own settings is built into electron-builder's
; uninstaller: the app passes --delete-app-data when you tick that box.)

!macro customUnInstall
  ; The same uninstaller also runs during every auto-update (to remove the old
  ; version). Only clean up on a real uninstall, or updates would switch off
  ; "start with my computer".
  ${ifNot} ${isUpdated}
    ; "Start SameSave with my computer". "SameSave" is the current name; the
    ; others are names older versions may have used.
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "SameSave"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "dev.samesave.app"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.SameSave"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "SameSave"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "dev.samesave.app"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "electron.app.SameSave"
  ${endIf}
!macroend
