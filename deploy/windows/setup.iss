; The Windows installer of a venue's own server. Built by .github/workflows/installer.yml:
;   ISCC /DVersion=<name> /DSource=<folder made by assemble.ts> deploy\windows\setup.iss
; All it does itself is ask and copy. The work is in install.ps1 and deploy\box.
#ifndef Version
  #error Give /DVersion
#endif
#ifndef Source
  #error Give /DSource
#endif

[Setup]
AppId={{8C3F2B7E-4C61-4C55-9B43-6D1F0B8F9A10}
AppName=MubinFlow F&B
AppVersion={#Version}
DefaultDirName={autopf}\MubinFlow
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputBaseFilename=MubinFlow-Setup-{#Version}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
SetupLogging=yes

[Files]
; A version is never changed once it is there: run again, for example to add a backup drive, it is the one in use.
Source: "{#Source}\release\*"; DestDir: "{app}\versions\{#Version}"; Flags: onlyifdoesntexist recursesubdirs createallsubdirs
; The database programs are in use while the service runs, and stay as first installed.
Source: "{#Source}\pgsql\*"; DestDir: "{app}\pgsql"; Flags: onlyifdoesntexist recursesubdirs createallsubdirs
Source: "install.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "launch.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "stop.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "task.ps1"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
; The shortcut that opens MubinFlow is made by install.ps1, which knows the port.
Name: "{commonprograms}\MubinFlow\Back up now"; Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\task.ps1"" -Do backup -App ""{app}"" -Data ""{commonappdata}\MubinFlow"""
Name: "{commonprograms}\MubinFlow\Put a backup back"; Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\task.ps1"" -Do restore -App ""{app}"" -Data ""{commonappdata}\MubinFlow"""

[Run]
Filename: "{commondesktop}\MubinFlow.url"; Description: "Open MubinFlow"; Flags: shellexec postinstall skipifsilent nowait; Check: Works

[UninstallRun]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\stop.ps1"" -App ""{app}"" -Data ""{commonappdata}\MubinFlow"""; Flags: runhidden waituntilterminated; RunOnceId: "stop"
Filename: "powershell.exe"; Parameters: "-NoProfile -Command ""Unregister-ScheduledTask -TaskName MubinFlow -Confirm:$false -ErrorAction SilentlyContinue; Remove-NetFirewallRule -Group 'MubinFlow server' -ErrorAction SilentlyContinue"""; Flags: runhidden waituntilterminated; RunOnceId: "task"

[UninstallDelete]
; The program only. The records in ProgramData stay, and so do the backups.
Type: filesandordirs; Name: "{app}"
Type: files; Name: "{commondesktop}\MubinFlow.url"

[Code]
var
  CloudPage, CopyPage, HttpsPage, RestorePage: TInputQueryWizardPage;
  SetupFailed: Boolean;

{ An exception after the files are copied is only shown: setup would still end as if all were well. }
function GetCustomSetupExitCode: Integer;
begin
  if SetupFailed then
    Result := 1
  else
    Result := 0;
end;

function Works: Boolean;
begin
  Result := not SetupFailed;
end;

function Installed: Boolean;
begin
  Result := FileExists(ExpandConstant('{commonappdata}\MubinFlow\current-version'));
end;

procedure InitializeWizard;
begin
  CloudPage := CreateInputQueryPage(wpWelcome, 'Do you use MubinFlow in the cloud?',
    'This computer then works together with it.',
    'Type the address where you open MubinFlow. Leave it empty if this computer works on its own.');
  CloudPage.Add('Cloud address (for example https://app.example.com):', False);
  CloudPage.Values[0] := ExpandConstant('{param:CLOUD|}');

  CopyPage := CreateInputQueryPage(CloudPage.ID, 'A copy away from this computer',
    'If this computer breaks or is stolen, this copy brings everything back.',
    'Plug in a USB drive or name a folder on another computer. The copy is encrypted. You can leave this empty and add it later by running this installer again. Turn on BitLocker for this drive too: the backups are encrypted, the database itself is not.');
  CopyPage.Add('Folder for the copy (for example E:\):', False);
  CopyPage.Values[0] := ExpandConstant('{param:COPY|}');

  HttpsPage := CreateInputQueryPage(CopyPage.ID, 'Safe address for phones (optional)',
    'Phones need it for the camera and for adding MubinFlow to the home screen.',
    'A free name from duckdns.org and its token, or a name of your own at Cloudflare and an API token. See the installation guide. Leave empty to skip.');
  HttpsPage.Add('Name (for example palm-marina.duckdns.org):', False);
  HttpsPage.Add('Token:', True);
  HttpsPage.Values[0] := ExpandConstant('{param:HTTPSNAME|}');
  HttpsPage.Values[1] := ExpandConstant('{param:HTTPSTOKEN|}');

  RestorePage := CreateInputQueryPage(HttpsPage.ID, 'Replacing a computer?',
    'Only if this computer takes over from one that broke and you have no cloud.',
    'Name the folder that holds the copy, and type the recovery key of the old computer. Otherwise leave both empty.');
  RestorePage.Add('Folder that holds the copy:', False);
  RestorePage.Add('Recovery key:', False);
  RestorePage.Values[0] := ExpandConstant('{param:RESTOREFROM|}');
  RestorePage.Values[1] := ExpandConstant('{param:KEY|}');
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  { On a computer that has MubinFlow, a new version is only copied. It goes in at night. }
  Result := Installed and ((PageID = CloudPage.ID) or (PageID = RestorePage.ID));
end;

function Quoted(Value: String): String;
begin
  StringChangeEx(Value, '\', '\\', True);
  StringChangeEx(Value, '"', '\"', True);
  Result := '"' + Trim(Value) + '"';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Answers, ResultFile, Parameters: String;
  Said: AnsiString;
  Code: Integer;
begin
  if CurStep <> ssPostInstall then
    exit;
  Answers := ExpandConstant('{tmp}\answers.json');
  ResultFile := ExpandConstant('{tmp}\result.txt');
  SaveStringToFile(Answers, Utf8Encode('{' +
    '"cloud": ' + Quoted(CloudPage.Values[0]) + ', ' +
    '"copy-dir": ' + Quoted(CopyPage.Values[0]) + ', ' +
    '"https-name": ' + Quoted(HttpsPage.Values[0]) + ', ' +
    '"https-token": ' + Quoted(HttpsPage.Values[1]) + ', ' +
    '"restore-from": ' + Quoted(RestorePage.Values[0]) + ', ' +
    { Off unless the supplier passes both when installing. }
    '"update-url": ' + Quoted(ExpandConstant('{param:UPDATEURL|}')) + ', ' +
    '"update-key": ' + Quoted(ExpandConstant('{param:UPDATEKEY|}')) + ', ' +
    '"key": ' + Quoted(RestorePage.Values[1]) + '}'), False);
  Parameters := ExpandConstant('-NoProfile -ExecutionPolicy Bypass -File "{app}\install.ps1" -App "{app}" -Data "{commonappdata}\MubinFlow" -Version "{#Version}"') +
    ' -Answers "' + Answers + '" -Result "' + ResultFile + '"';
  if (not Exec('powershell.exe', Parameters, '', SW_HIDE, ewWaitUntilTerminated, Code)) or (Code <> 0) then
  begin
    DeleteFile(Answers);
    SetupFailed := True;
    SuppressibleMsgBox(ExpandConstant('MubinFlow could not be set up. Your records are kept. Run this installer again, and if it fails again send us the file {commonappdata}\MubinFlow\setup.log'), mbCriticalError, MB_OK, IDOK);
    exit;
  end;
  DeleteFile(Answers);
  if LoadStringFromFile(ResultFile, Said) then
  begin
    SuppressibleMsgBox(String(Said), mbInformation, MB_OK, IDOK);
    DeleteFile(ResultFile);
  end;
end;
