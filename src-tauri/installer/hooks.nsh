; Barra de progreso del instalador con los colores de CaesarGit (fondo #22252B, barra #4D88FF).
; Los colores van en formato BGR. Si algo falla (p. ej. instalación silenciosa sin ventana) no pasa nada.
!macro NSIS_HOOK_PREINSTALL
  Push $R0
  Push $R1
  FindWindow $R0 "#32770" "" $HWNDPARENT
  IntCmp $R0 0 caesargit_skip_bar caesargit_skip_bar
  GetDlgItem $R1 $R0 1004
  IntCmp $R1 0 caesargit_skip_bar caesargit_skip_bar
  System::Call 'uxtheme::SetWindowTheme(i $R1, w " ", w " ")'
  SendMessage $R1 0x2001 0 0x2B2522
  SendMessage $R1 0x409 0 0xFF884D
  caesargit_skip_bar:
  Pop $R1
  Pop $R0
!macroend
