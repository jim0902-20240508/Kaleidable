[Setup]
AppName=Kaleidable
AppVersion={#Version}
AppId={{6F3C2D40-7B1E-4C55-9A0D-4B6B0D5E21A7}
DefaultDirName={autopf}\Kaleidable
DefaultGroupName=Kaleidable
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir={#Output}
OutputBaseFilename=Kaleidable-{#Version}-windows
Compression=lzma2
SolidCompression=yes
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayIcon={app}\Kaleidable.exe

[Files]
Source: "{#Source}\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{group}\Kaleidable"; Filename: "{app}\Kaleidable.exe"
Name: "{autodesktop}\Kaleidable"; Filename: "{app}\Kaleidable.exe"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "桌面捷徑"; Flags: unchecked

[Registry]
Root: HKA; Subkey: "Software\Classes\Kaleidable.file\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\Kaleidable.exe"" ""%1"""; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Kaleidable.file"; ValueType: string; ValueName: ""; ValueData: "Kaleidable"; Flags: uninsdeletekey
{#Registry}

[Run]
Filename: "{app}\Kaleidable.exe"; Description: "啟動 Kaleidable"; Flags: nowait postinstall skipifsilent
