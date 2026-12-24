Option Explicit

Dim shell, fso, appDir, serverEntry, distIndex
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

appDir = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = appDir

serverEntry = appDir & "\dist-server\server.mjs"
distIndex = appDir & "\dist\index.html"

If Not fso.FileExists(serverEntry) Or Not fso.FileExists(distIndex) Then
    MsgBox "Application build files were not found (dist\index.html or dist-server\server.mjs)." & vbCrLf & vbCrLf & _
           "Please reinstall CRODS STUDIO.", vbCritical, "CRODS STUDIO"
    WScript.Quit 1
End If

Dim nodeExe
nodeExe = FindNodeExecutable()
If nodeExe = "" Then
    Dim dlChoice
    dlChoice = MsgBox("Node.js is required to run CRODS STUDIO, but it was not found on your system." & vbCrLf & vbCrLf & _
                      "Open https://nodejs.org in your browser to download Node.js LTS?", vbYesNo + vbInformation, "CRODS STUDIO — Node.js Required")
    If dlChoice = vbYes Then
        shell.Run "https://nodejs.org", 1, False
    End If
    WScript.Quit 1
End If

Dim browserExe
browserExe = FindAppBrowser()
If browserExe = "" Then
    MsgBox "Neither Microsoft Edge nor Google Chrome was found on this PC." & vbCrLf & vbCrLf & _
           "CRODS STUDIO requires Edge or Chrome to open the desktop window and render videos.", vbCritical, "CRODS STUDIO"
    WScript.Quit 1
End If

' Resolve writable location for user data (falls back to %LOCALAPPDATA%\CRODS STUDIO when in Program Files)
Dim workDir, dataDir, envFile
If IsDirectoryWritable(appDir) Then
    workDir = appDir
Else
    workDir = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\CRODS STUDIO"
    EnsureFolder workDir
End If

dataDir = workDir & "\data"
EnsureFolder dataDir

If fso.FileExists(workDir & "\.env") Then
    envFile = workDir & "\.env"
ElseIf fso.FileExists(appDir & "\.env") Then
    envFile = appDir & "\.env"
Else
    envFile = workDir & "\.env"
End If

' Free port 3005 if a previous instance is still listening
KillServerOnPort3005

' Configure process environment and start backend silently in background
Dim procEnv
Set procEnv = shell.Environment("PROCESS")
procEnv("NODE_ENV") = "production"
procEnv("HOST") = "127.0.0.1"
procEnv("PORT") = "3005"
procEnv("CRODS_APP_DIR") = appDir
procEnv("CRODS_DATA_DIR") = dataDir
procEnv("CRODS_ENV_FILE") = envFile
procEnv("CRODS_DIST_DIR") = appDir & "\dist"

Dim serverCmd
shell.Run "cmd.exe /c for /f ""tokens=5"" %a in ('netstat -aon ^| find "":3005""') do taskkill /F /PID %a", 0, True
serverCmd = """" & nodeExe & """ """ & serverEntry & """"
shell.Run serverCmd, 0, False

' Wait for HTTP 200 OK from /api/system-check (up to 20 seconds)
If Not WaitForServerReady("http://127.0.0.1:3005/api/system-check", 20000) Then
    KillServerOnPort3005
    MsgBox "CRODS STUDIO server failed to respond on http://127.0.0.1:3005 within 20 seconds." & vbCrLf & vbCrLf & _
           "Check that Node.js 20+ works cleanly and port 3005 is not blocked.", vbCritical, "CRODS STUDIO — Startup Error"
    WScript.Quit 1
End If

' Store browser app profile inside %TEMP%\crods-studio-webview
Dim profileDir
profileDir = shell.ExpandEnvironmentStrings("%TEMP%") & "\crods-studio-webview"
EnsureFolder profileDir

Dim browserCmd
browserCmd = """" & browserExe & """ --app=http://127.0.0.1:3005 --user-data-dir=""" & profileDir & """ --window-size=1440,900 --no-first-run --no-default-browser-check"

' Wait until user closes the desktop app window, then terminate the server on port 3005
shell.Run browserCmd, 1, True
KillServerOnPort3005
WScript.Quit 0

Sub EnsureFolder(folderPath)
    Dim parentPath
    If fso.FolderExists(folderPath) Then Exit Sub
    parentPath = fso.GetParentFolderName(folderPath)
    If parentPath <> "" And Not fso.FolderExists(parentPath) Then
        EnsureFolder parentPath
    End If
    On Error Resume Next
    fso.CreateFolder folderPath
    On Error GoTo 0
End Sub

Function IsDirectoryWritable(dirPath)
    Dim probePath, ts
    IsDirectoryWritable = False
    On Error Resume Next
    probePath = dirPath & "\.crods_write_test.tmp"
    Set ts = fso.CreateTextFile(probePath, True)
    If Err.Number = 0 Then
        ts.WriteLine "ok"
        ts.Close
        fso.DeleteFile probePath, True
        IsDirectoryWritable = True
    End If
    Err.Clear
    On Error GoTo 0
End Function

Sub KillServerOnPort3005()
    On Error Resume Next
    shell.Run "cmd.exe /c for /f ""tokens=5"" %a in ('netstat -ano ^| findstr "":3005 "" ^| findstr ""LISTENING""') do taskkill /F /T /PID %a >nul 2>&1", 0, True
    On Error GoTo 0
End Sub

Function WaitForServerReady(url, maxWaitMs)
    Dim elapsed, http
    WaitForServerReady = False
    elapsed = 0
    Do While elapsed < maxWaitMs
        On Error Resume Next
        Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
        If Err.Number <> 0 Then
            Err.Clear
            Set http = CreateObject("MSXML2.XMLHTTP")
        End If
        http.Open "GET", url, False
        http.Send
        If Err.Number = 0 Then
            If http.Status = 200 Then
                On Error GoTo 0
                WaitForServerReady = True
                Exit Function
            End If
        End If
        Err.Clear
        On Error GoTo 0
        WScript.Sleep 250
        elapsed = elapsed + 250
    Loop
End Function

Function FindNodeExecutable()
    Dim whereStatus, candidates, i, p
    On Error Resume Next
    whereStatus = shell.Run("cmd.exe /c where node >nul 2>&1", 0, True)
    If whereStatus = 0 Then
        FindNodeExecutable = "node"
        On Error GoTo 0
        Exit Function
    End If
    On Error GoTo 0

    candidates = Array( _
        shell.ExpandEnvironmentStrings("%ProgramFiles%\nodejs\node.exe"), _
        shell.ExpandEnvironmentStrings("%ProgramFiles(x86)%\nodejs\node.exe"), _
        shell.ExpandEnvironmentStrings("%LocalAppData%\Programs\nodejs\node.exe") _
    )
    For i = 0 To UBound(candidates)
        p = candidates(i)
        If fso.FileExists(p) Then
            FindNodeExecutable = p
            Exit Function
        End If
    Next
    FindNodeExecutable = ""
End Function

Function FindAppBrowser()
    Dim candidates, i, p, regVal
    candidates = Array( _
        shell.ExpandEnvironmentStrings("%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"), _
        shell.ExpandEnvironmentStrings("%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"), _
        shell.ExpandEnvironmentStrings("%LocalAppData%\Microsoft\Edge\Application\msedge.exe"), _
        shell.ExpandEnvironmentStrings("%ProgramFiles%\Google\Chrome\Application\chrome.exe"), _
        shell.ExpandEnvironmentStrings("%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"), _
        shell.ExpandEnvironmentStrings("%LocalAppData%\Google\Chrome\Application\chrome.exe") _
    )
    For i = 0 To UBound(candidates)
        p = candidates(i)
        If fso.FileExists(p) Then
            FindAppBrowser = p
            Exit Function
        End If
    Next

    On Error Resume Next
    regVal = shell.RegRead("HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe\")
    If Err.Number = 0 And fso.FileExists(regVal) Then
        FindAppBrowser = regVal
        On Error GoTo 0
        Exit Function
    End If
    Err.Clear
    regVal = shell.RegRead("HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe\")
    If Err.Number = 0 And fso.FileExists(regVal) Then
        FindAppBrowser = regVal
        On Error GoTo 0
        Exit Function
    End If
    On Error GoTo 0

    FindAppBrowser = ""
End Function
