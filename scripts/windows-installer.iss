; Inno Setup script for Manta IDE Windows x64 per-user installer (no admin required).
#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif
#ifndef SourceDir
  #define SourceDir "stage-installer"
#endif
#ifndef OutputDir
  #define OutputDir "release"
#endif

[Setup]
AppId={{7D5E4C9A-2F6B-4B8E-9C1A-84E3F5B2D601}
AppName=Manta IDE
AppVersion={#AppVersion}
AppPublisher=Manta contributors
AppPublisherURL=https://github.com/givememonkblanc/manta-ide
AppSupportURL=https://github.com/givememonkblanc/manta-ide/issues
DefaultDirName={localappdata}\Programs\Manta IDE
DefaultGroupName=Manta IDE
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OutputDir}
OutputBaseFilename=Manta-IDE-Setup-x64
SetupIconFile=..\assets\manta-icon.ico
UninstallDisplayIcon={app}\Manta IDE.exe
LicenseFile=..\LICENSE
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
DisableProgramGroupPage=yes
ChangesEnvironment=yes

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Additional shortcuts:"

[Files]
Source: "{#SourceDir}\*"; Excludes: "manta-cli.lock.json"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#SourceDir}\resources\bin\manta-cli.lock.json"; DestDir: "{app}\resources\bin"; Flags: ignoreversion; AfterInstall: VerifyPair

[Icons]
Name: "{autoprograms}\Manta IDE"; Filename: "{app}\Manta IDE.exe"
Name: "{autodesktop}\Manta IDE"; Filename: "{app}\Manta IDE.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\Manta IDE.exe"; Description: "Launch Manta IDE"; Flags: nowait postinstall skipifsilent

[Code]
procedure VerifyPair;
var
  Code: Integer;
begin
  if not Exec(ExpandConstant('{app}\Manta IDE.exe'), '--check-cli', ExpandConstant('{app}'),
              SW_HIDE, ewWaitUntilTerminated, Code) or (Code <> 0) then
    RaiseException('Manta CLI and Pado failed the IDE compatibility check.');
end;

procedure UpdateCliPath(Installing: Boolean);
var
  Current, Segment, BinDir, Updated: String;
  Separator: Integer;
begin
  BinDir := ExpandConstant('{app}\resources\bin');
  Current := '';
  if RegValueExists(HKCU, 'Environment', 'Path') and
     not RegQueryStringValue(HKCU, 'Environment', 'Path', Current) then
    RaiseException('Cannot read user PATH');
  Updated := '';
  if Installing then Updated := BinDir;
  while Current <> '' do begin
    Separator := Pos(';', Current);
    if Separator = 0 then Separator := Length(Current) + 1;
    Segment := Copy(Current, 1, Separator - 1);
    Delete(Current, 1, Separator);
    if (Segment <> '') and (CompareText(Segment, BinDir) <> 0) then begin
      if Updated <> '' then Updated := Updated + ';';
      Updated := Updated + Segment;
    end;
  end;
  if not RegWriteExpandStringValue(HKCU, 'Environment', 'Path', Updated) then
    RaiseException('Cannot update user PATH');
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then UpdateCliPath(True);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usPostUninstall then UpdateCliPath(False);
end;
