[Setup]
AppId=ClassBroom
AppName=ClassBroom
AppVersion=2.3.0
VersionInfoDescription=ClassBroom - 桌面课程与天气挂件
VersionInfoProductName=ClassBroom
VersionInfoCompany=JunLoye
VersionInfoCopyright=Copyright © 2026 JunLoye
SetupIconFile=www\app.ico
AppPublisher=ClassBroom
AppPublisherURL=https://github.com/JunLoye/ClassBroom
AppSupportURL=https://github.com/JunLoye/ClassBroom
AppUpdatesURL=https://github.com/JunLoye/ClassBroom

; 安装到 Program Files（因为有了管理员权限，这里会解析为 C:\Program Files\ClassBroom）
DefaultDirName={autopf}\ClassBroom
DefaultGroupName=ClassBroom
DisableProgramGroupPage=yes
UsePreviousAppDir=no

OutputDir=installer
OutputBaseFilename=ClassBroom-Setup-v2.3.0
Compression=lzma2/ultra
SolidCompression=yes

WizardStyle=modern
SetupLogging=yes

; ================= 关键修改 =================
; 强制要求管理员权限，双击 exe 时立刻触发 UAC 弹窗
PrivilegesRequired=admin
; 移除所有的降权选项（如 lowest），确保用户无法以普通权限绕过
; ============================================

CloseApplications=yes
RestartApplications=no

ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "chinesesimplified"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "dist\classbroom\classbroom-win_x64.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "dist\classbroom\classbroom-crypto.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "dist\classbroom\resources.neu"; DestDir: "{app}"; Flags: ignoreversion
Source: "www\app.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "www\tray.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "dist\classbroom\WebView2Loader.dll"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist

[Icons]
Name: "{group}\ClassBroom"; Filename: "{app}\classbroom-win_x64.exe"; IconFilename: "{app}\app.ico"
Name: "{autodesktop}\ClassBroom"; Filename: "{app}\classbroom-win_x64.exe"; IconFilename: "{app}\app.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\classbroom-win_x64.exe"; Description: "{cm:LaunchProgram,ClassBroom}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{app}\.tmp"
Type: filesandordirs; Name: "{app}\logs"