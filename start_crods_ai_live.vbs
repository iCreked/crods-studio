' ============================================================
'  CRODS STUDIO - silent launcher (with auto setup delegate)
'  - If node_modules or fresh dist/ is missing, opens start.bat
'    visibly so automatic install/build progress is shown.
'  - Otherwise starts the local studio server silently in
'    production mode on port 3005 and opens a clean app window.
'
'  ASCII-only on purpose: wscript reads .vbs as ANSI.
' ============================================================
Option Explicit

Dim fso, shell, scriptDir, port, appUrl, healthUrl, dataDir, logFile
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
port = 3005
appUrl = "http://localhost:" & port & "/"
healthUrl = appUrl & "api/health"
dataDir = fso.BuildPath(scriptDir, "data")
If Not fso.FolderExists(dataDir) Then fso.CreateFolder(dataDir)
logFile = fso.BuildPath(dataDir, "server.log")

Const WAIT_STEPS = 60   ' 60 x 500ms = 30s per attempt

' ------------------------------------------------------------
' Is the studio already answering on our port?
' ------------------------------------------------------------
Function IsServerUp()
  Dim http
  IsServerUp = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  If Err.Number <> 0 Then
    Err.Clear
    Set http = CreateObject("MSXML2.XMLHTTP")
  End If
  If Err.Number = 0 Then
    http.open "GET", healthUrl, False
    http.send
    If Err.Number = 0 Then
      If http.status = 200 Then IsServerUp = True
    End If
  End If
  Err.Clear
  On Error GoTo 0
End Function

Sub WaitForServer()
  Dim i
  For i = 1 To WAIT_STEPS
    WScript.Sleep 500
    If IsServerUp() Then Exit Sub
  Next
End Sub

' ------------------------------------------------------------
' Check whether dist\index.html is missing or older than sources
' ------------------------------------------------------------
Function NeedsInstallOrBuild()
  Dim nmDir, distFile, marker, psCmd, stream, text
  NeedsInstallOrBuild = False

  nmDir = fso.BuildPath(scriptDir, "node_modules")
  distFile = fso.BuildPath(scriptDir, "dist\index.html")
  If Not fso.FolderExists(nmDir) Or Not fso.FileExists(distFile) Then
    NeedsInstallOrBuild = True
    Exit Function
  End If

  marker = fso.BuildPath(dataDir, "needs_build.tmp")
  On Error Resume Next
  If fso.FileExists(marker) Then fso.DeleteFile marker, True
  shell.CurrentDirectory = scriptDir
  psCmd = "powershell -NoProfile -Command ""$d=(Get-Item 'dist\index.html').LastWriteTimeUtc; " & _
          "$need='0'; foreach($p in @('index.html','package.json','vite.config.ts')){" & _
          "if((Test-Path $p) -and ((Get-Item $p).LastWriteTimeUtc -gt $d)){$need='1'}}; " & _
          "if($need -eq '0' -and (Test-Path 'src')){" & _
          "$n=Get-ChildItem -Path 'src' -Recurse -File | Where-Object {$_.LastWriteTimeUtc -gt $d} | Select-Object -First 1; " & _
          "if($n){$need='1'}}; [IO.File]::WriteAllText('" & Replace(marker, "'", "''") & "', $need)"""
  shell.Run psCmd, 0, True
  If fso.FileExists(marker) Then
    Set stream = fso.OpenTextFile(marker, 1)
    text = Trim(stream.ReadAll())
    stream.Close
    fso.DeleteFile marker, True
    If text = "1" Then NeedsInstallOrBuild = True
  End If
  Err.Clear
  On Error GoTo 0
End Function

' ------------------------------------------------------------
' Detect the Node.js major version WITHOUT piping stdout
' ------------------------------------------------------------
Function NodeMajor()
  Dim marker, cmd, text, stream
  NodeMajor = 0
  marker = fso.BuildPath(dataDir, "node_version.tmp")
  On Error Resume Next
  If fso.FileExists(marker) Then fso.DeleteFile marker, True
  Err.Clear

  cmd = "cmd /c node -e ""require('fs').writeFileSync(process.argv[1], process.versions.node)"" """ & marker & """"
  shell.Run cmd, 0, True

  If fso.FileExists(marker) Then
    Set stream = fso.OpenTextFile(marker, 1)
    text = Trim(stream.ReadAll())
    stream.Close
    fso.DeleteFile marker, True
    If Len(text) > 0 Then NodeMajor = CLng(Val(text))
  End If
  Err.Clear
  On Error GoTo 0
End Function

' ------------------------------------------------------------
' Kill leftover node processes serving THIS project
' ------------------------------------------------------------
Sub StopProjectServers()
  Dim wmi, procs, p, cmdLine
  On Error Resume Next
  Set wmi = GetObject("winmgmts:\\.\root\cimv2")
  If Err.Number = 0 Then
    Set procs = wmi.ExecQuery("SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name='node.exe'")
    If Err.Number = 0 Then
      For Each p In procs
        cmdLine = "" & p.CommandLine
        If InStr(LCase(cmdLine), LCase(scriptDir)) > 0 Then
          p.Terminate()
        End If
      Next
    End If
  End If
  Err.Clear
  On Error GoTo 0
End Sub

' ------------------------------------------------------------
' Launch the server silently in production mode
' ------------------------------------------------------------
Sub LaunchServer(runnerCmd)
  Dim cmd
  shell.CurrentDirectory = scriptDir
  cmd = "cmd /c set PORT=" & port & "&& set NODE_ENV=production&& " & runnerCmd _
        & " >> """ & logFile & """ 2>&1"
  shell.Run cmd, 0, False
End Sub

Function ServerPath()
  ServerPath = """" & fso.BuildPath(scriptDir, "server.ts") & """"
End Function

Sub EnsureServer()
  Dim major, tsxPath, runners, i

  If IsServerUp() Then Exit Sub

  major = NodeMajor()
  tsxPath = fso.BuildPath(scriptDir, "node_modules\.bin\tsx.cmd")

  If major >= 23 Then
    runners = Array("node " & ServerPath(), _
                    "node --experimental-strip-types " & ServerPath(), _
                    """" & tsxPath & """ " & ServerPath())
  ElseIf major = 22 Then
    runners = Array("node --experimental-strip-types " & ServerPath(), _
                    "node " & ServerPath(), _
                    """" & tsxPath & """ " & ServerPath())
  Else
    runners = Array("node --experimental-strip-types " & ServerPath(), _
                    "node " & ServerPath(), _
                    """" & tsxPath & """ " & ServerPath())
  End If

  For i = 0 To UBound(runners)
    If InStr(runners(i), "tsx.cmd") = 0 Or fso.FileExists(tsxPath) Then
      LaunchServer runners(i)
      WaitForServer
      If IsServerUp() Then Exit Sub
      StopProjectServers
      WScript.Sleep 800
    End If
  Next
End Sub

' ------------------------------------------------------------
' Open a clean app window (Chrome preferred, then Edge)
' ------------------------------------------------------------
Sub OpenAppWindow()
  Dim candidates, i, exe
  candidates = Array( _
    shell.ExpandEnvironmentStrings("%ProgramFiles%") & "\Google\Chrome\Application\chrome.exe", _
    shell.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Google\Chrome\Application\chrome.exe", _
    shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Google\Chrome\Application\chrome.exe", _
    shell.ExpandEnvironmentStrings("%ProgramFiles%") & "\Microsoft\Edge\Application\msedge.exe", _
    shell.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe" _
  )

  For i = 0 To UBound(candidates)
    exe = candidates(i)
    If fso.FileExists(exe) Then
      shell.Run """" & exe & """ --app=" & appUrl & " --new-window", 1, False
      Exit Sub
    End If
  Next

  shell.Run appUrl, 1, False
End Sub

' ============================================================
'  MAIN
' ============================================================
If IsServerUp() Then
  OpenAppWindow
  WScript.Quit 0
End If

If NeedsInstallOrBuild() Then
  Dim batPath
  batPath = fso.BuildPath(scriptDir, "start.bat")
  If fso.FileExists(batPath) Then
    shell.CurrentDirectory = scriptDir
    shell.Run """" & batPath & """", 1, False
    WScript.Quit 0
  End If
End If

EnsureServer

If IsServerUp() Then
  OpenAppWindow
Else
  MsgBox "CRODS STUDIO could not start the server on port " & port & "." & vbCrLf & vbCrLf & _
         "Log: " & logFile & vbCrLf & vbCrLf & _
         "Try running start.bat directly in:" & vbCrLf & _
         scriptDir, 16, "CRODS STUDIO"
End If
