Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
base = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = base

electron = base & "\node_modules\electron\dist\electron.exe"
indexHtml = base & "\dist\index.html"

If Not fso.FileExists(electron) Then
  MsgBox "Kesit calistirilamadi." & vbCrLf & vbCrLf & _
    "Gelistirici modu icin once sunu calistirin:" & vbCrLf & _
    "  npm install" & vbCrLf & vbCrLf & _
    "Hazir uygulama icin GitHub Actions'dan indirilen" & vbCrLf & _
    "Kesit-Portable-*.exe dosyasini acin.", 48, "Kesit"
  WScript.Quit 1
End If

If Not fso.FileExists(indexHtml) Then
  shell.Run "cmd /c npm run build >nul 2>&1", 0, True
End If

If Not fso.FileExists(indexHtml) Then
  MsgBox "Arayuz derlenemedi (dist/index.html yok)." & vbCrLf & _
    "Once 'npm run build' calistirin.", 48, "Kesit"
  WScript.Quit 1
End If

shell.Run Chr(34) & electron & Chr(34) & " .", 0, False
