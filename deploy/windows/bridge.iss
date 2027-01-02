; The Windows installer of the bridge: the program beside the printers of a venue. Built by
; .github/workflows/bridge-installer.yml:
;   ISCC /DVersion=<name> /DSource=<folder made by bridge-assemble.ts> deploy\windows\bridge.iss
; It asks for the server's address and the code from Settings, Printers and hardware, and copies. The work is in
; bridge-install.ps1. Silent: /VERYSILENT /SERVER=http://192.168.1.10 /CODE=12345678
#ifndef Version
  #error Give /DVersion
#endif
#ifndef Source
  #error Give /DSource
#endif

[Setup]
AppId={{5B1A7E52-2E0B-4B0F-9C55-7D9E2A64C1B3}
AppName=MubinFlow Bridge
AppVersion={#Version}
DefaultDirName={autopf}\MubinFlow Bridge
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputBaseFilename=MubinFlow-Bridge-Setup-{#Version}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
SetupLogging=yes

[Files]
Source: "{#Source}\bridge\*"; DestDir: "{app}\bridge"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Source}\node\*"; DestDir: "{app}\node"; Flags: ignoreversion
Source: "bridge-install.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "bridge-launch.ps1"; DestDir: "{app}"; Flags: ignoreversion

[UninstallRun]
Filename: "powershell.exe"; Parameters: "-NoProfile -Command ""Stop-ScheduledTask -TaskName 'MubinFlow Bridge' -ErrorAction SilentlyContinue; Unregister-ScheduledTask -TaskName 'MubinFlow Bridge' -Confirm:$false -ErrorAction SilentlyContinue; Get-Process node -ErrorAction SilentlyContinue | Where-Object Path -like '{app}\*' | Stop-Process -Force"""; Flags: runhidden waituntilterminated; RunOnceId: "task"

[UninstallDelete]
; The program only. What it printed and its connection stay in ProgramData.
Type: filesandordirs; Name: "{app}"

[Code]
var
  ConnectPage: TInputQueryWizardPage;

function Connected: Boolean;
begin
  Result := FileExists(ExpandConstant('{commonappdata}\MubinFlow Bridge\connection.json'));
end;

procedure InitializeWizard;
begin
  ConnectPage := CreateInputQueryPage(wpWelcome, 'Connect this computer',
    'In MubinFlow open Settings, Printers and hardware, and choose Connect a computer.',
    'Type the address you open MubinFlow at, and the 8 digit code shown there.');
  ConnectPage.Add('Address (for example http://192.168.1.10):', False);
  ConnectPage.Add('Code:', False);
  ConnectPage.Values[0] := ExpandConstant('{param:SERVER|}');
  ConnectPage.Values[1] := ExpandConstant('{param:CODE|}');
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  { A new version on a connected computer asks nothing. }
  Result := Connected and (PageID = ConnectPage.ID);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  { The running program holds node.exe. }
  Exec('powershell.exe', '-NoProfile -Command "Stop-ScheduledTask -TaskName ''MubinFlow Bridge'' -ErrorAction SilentlyContinue; Get-Process node -ErrorAction SilentlyContinue | Where-Object Path -like ''' +
    ExpandConstant('{app}') + '\*'' | Stop-Process -Force"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Result := '';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Parameters, Address, Digits: String;
  Code: Integer;
begin
  if CurStep <> ssPostInstall then
    exit;
  Address := Trim(ConnectPage.Values[0]);
  Digits := Trim(ConnectPage.Values[1]);
  StringChangeEx(Address, '"', '', True);
  StringChangeEx(Digits, '"', '', True);
  Parameters := ExpandConstant('-NoProfile -ExecutionPolicy Bypass -File "{app}\bridge-install.ps1" -App "{app}" -Data "{commonappdata}\MubinFlow Bridge"');
  if not Connected then
    Parameters := Parameters + ' -Server "' + Address + '" -Code "' + Digits + '"';
  if (not Exec('powershell.exe', Parameters, '', SW_HIDE, ewWaitUntilTerminated, Code)) or (Code <> 0) then
    RaiseException(ExpandConstant('This computer could not be connected. Check the address and make a new code, then run the installer again. See {commonappdata}\MubinFlow Bridge\setup.log'));
end;
