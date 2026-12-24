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

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Additional shortcuts:"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\Manta IDE"; Filename: "{app}\Manta IDE.exe"
Name: "{autodesktop}\Manta IDE"; Filename: "{app}\Manta IDE.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\Manta IDE.exe"; Description: "Launch Manta IDE"; Flags: nowait postinstall skipifsilent
