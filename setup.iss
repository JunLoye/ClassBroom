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

DefaultDirName={autopf}\ClassBroom
DefaultGroupName=ClassBroom
DisableProgramGroupPage=yes
UsePreviousAppDir=no

OutputDir=installer
OutputBaseFilename=ClassBroom-Setup-v2.3.0
Compression=lzma2/ultra64
SolidCompression=yes
; 禁用 SetupLdr，安装程序直接读取同目录的 .bin 文件，不在 %TEMP% 创建 is-*.tmp
UseSetupLdr=no
WizardStyle=modern
; 输出安装日志到 {tmp}\Setup Log*.txt，便于定位解压/权限问题
SetupLogging=yes

; 默认按当前用户安装（{autopf} 在非管理员模式解析为 %LOCALAPPDATA%\Programs），
; 安装向导可选择“为当前用户”或“为所有用户”安装。
; 程序自身仍内嵌 requireAdministrator，启动时单独提权。
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog commandline

CloseApplications=yes
RestartApplications=no

ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "chinesesimplified"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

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

[Code]
const
  AppCompatLayers = 'Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers';

function InitializeSetup(): Boolean;
begin
  Result := True;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ExePath: String;
begin
  if CurStep = ssPostInstall then
  begin
    ExePath := ExpandConstant('{app}\classbroom-win_x64.exe');
    RegWriteStringValue(HKCU, AppCompatLayers, ExePath, 'RUNASADMIN');
    RegWriteStringValue(HKCU64, AppCompatLayers, ExePath, 'RUNASADMIN');
    if IsAdminInstallMode then
      RegWriteStringValue(HKLM64, AppCompatLayers, ExePath, 'RUNASADMIN');
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  ExePath: String;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    ExePath := ExpandConstant('{app}\classbroom-win_x64.exe');
    RegDeleteValue(HKCU, AppCompatLayers, ExePath);
    RegDeleteValue(HKCU64, AppCompatLayers, ExePath);
    RegDeleteValue(HKLM64, AppCompatLayers, ExePath);
  end;
end;