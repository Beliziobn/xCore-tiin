//go:build windows

package main

import (
	"embed"
	"encoding/base64"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"github.com/jchv/go-webview2"
	"golang.org/x/sys/windows/registry"
)

const (
	appName          = "SIGRE Quêssua"
	appFolderName    = "SIGRE Quessua"
	appExeName       = "SIGRE-Quessua.exe"
	appTitle         = "SIGRE Quêssua — Sistema Integrado de Gestão Escolar"
	appPublisher     = "Sigre Tech — DME Quêssua"
	appVersion       = "2.4.0"
	appUserModelID   = "SigreTech.SigreQuessua"
	appUserModelReg  = `Software\Classes\AppUserModelId\SigreTech.SigreQuessua`
	uninstallRegKey  = `Software\Microsoft\Windows\CurrentVersion\Uninstall\SigreQuessua`
	appPathsRegKey   = `Software\Microsoft\Windows\CurrentVersion\App Paths\SIGRE-Quessua.exe`
	livePortalOrigin = "https://sigredmedoquessua.com"
)

//go:embed icon.ico
var embeddedIconICO []byte

//go:embed sigre.png
var embeddedIconPNG []byte

//go:embed all:app
var embeddedAppFS embed.FS

var (
	user32               = syscall.NewLazyDLL("user32.dll")
	procLoadIconW        = user32.NewProc("LoadIconW")
	procSendMessageW     = user32.NewProc("SendMessageW")
	procShowWindow       = user32.NewProc("ShowWindow")
	procSetProcessDpiCtx = user32.NewProc("SetProcessDpiAwarenessContext")
	procMessageBoxW      = user32.NewProc("MessageBoxW")

	kernel32             = syscall.NewLazyDLL("kernel32.dll")
	procGetModuleHandleW = kernel32.NewProc("GetModuleHandleW")

	shell32                    = syscall.NewLazyDLL("shell32.dll")
	procShellExecuteW          = shell32.NewProc("ShellExecuteW")
	procSetCurrentAppUserModel = shell32.NewProc("SetCurrentProcessExplicitAppUserModelID")
	procSHChangeNotify         = shell32.NewProc("SHChangeNotify")
)

const (
	wmSetIcon        = 0x0080
	iconSmall        = 0
	iconBig          = 1
	swShowNormal     = 1
	swShowMax        = 3
	dpiPerMonV2      = ^uintptr(3)
	createNoWindow   = 0x08000000
	shcneAssocChange = 0x08000000
	shcnfIdList      = 0x0000
	mbOk             = 0x00000000
	mbIconInfo       = 0x00000040
)

var unsafeFilenameChars = regexp.MustCompile(`[^a-zA-Z0-9._\-\s()]`)

func utf16Ptr(s string) *uint16 {
	p, _ := syscall.UTF16PtrFromString(s)
	return p
}

func showInfoDialog(title, msg string) {
	procMessageBoxW.Call(0, uintptr(unsafe.Pointer(utf16Ptr(msg))), uintptr(unsafe.Pointer(utf16Ptr(title))), mbOk|mbIconInfo)
}

func openExternalWindows(rawURL string) bool {
	u := strings.TrimSpace(rawURL)
	if u == "" {
		return false
	}
	lower := strings.ToLower(u)
	allowed := strings.HasPrefix(lower, "https://") ||
		strings.HasPrefix(lower, "http://") ||
		strings.HasPrefix(lower, "mailto:") ||
		strings.HasPrefix(lower, "tel:") ||
		strings.HasPrefix(lower, "sms:") ||
		strings.HasPrefix(lower, "whatsapp:")
	if !allowed {
		return false
	}
	return shellOpenURI(u)
}

func shellOpenURI(uri string) bool {
	ret, _, _ := procShellExecuteW.Call(
		0,
		uintptr(unsafe.Pointer(utf16Ptr("open"))),
		uintptr(unsafe.Pointer(utf16Ptr(uri))),
		0,
		0,
		swShowNormal,
	)
	return ret > 32
}

func openWindowsSettings(target string) bool {
	key := strings.ToLower(strings.TrimSpace(target))
	var settingsURI string
	switch key {
	case "notifications":
		settingsURI = "ms-settings:privacy-notifications"
	case "location":
		settingsURI = "ms-settings:privacy-location"
	case "camera":
		settingsURI = "ms-settings:privacy-webcam"
	case "microphone":
		settingsURI = "ms-settings:privacy-microphone"
	default:
		settingsURI = "ms-settings:privacy"
	}
	return shellOpenURI(settingsURI)
}

func sanitizeFilename(name string) string {
	base := filepath.Base(strings.TrimSpace(name))
	if base == "" || base == "." || base == ".." {
		return "documento-sigre.pdf"
	}
	cleaned := unsafeFilenameChars.ReplaceAllString(base, "_")
	cleaned = strings.TrimSpace(cleaned)
	if cleaned == "" {
		return "documento-sigre.pdf"
	}
	if len(cleaned) > 120 {
		cleaned = cleaned[:120]
	}
	return cleaned
}

func saveBase64ToDownloads(arg1, arg2 string) (string, error) {
	// Support both (base64Data, fileName) and (fileName, base64Data)
	a := strings.TrimSpace(arg1)
	b := strings.TrimSpace(arg2)
	var filename, base64Data string
	if len(a) <= 160 && !strings.HasPrefix(a, "data:") && strings.Contains(a, ".") && len(b) > len(a) {
		filename, base64Data = a, b
	} else {
		base64Data, filename = a, b
	}

	raw := strings.TrimSpace(base64Data)
	if idx := strings.Index(raw, ","); idx >= 0 && strings.Contains(strings.ToLower(raw[:idx]), "base64") {
		raw = raw[idx+1:]
	}
	decoded, err := base64.StdEncoding.DecodeString(raw)
	if err != nil {
		decoded, err = base64.RawStdEncoding.DecodeString(raw)
		if err != nil {
			return "", fmt.Errorf("dados base64 inválidos")
		}
	}
	if len(decoded) == 0 || len(decoded) > 50*1024*1024 {
		return "", fmt.Errorf("tamanho de ficheiro inválido")
	}

	homeDir, err := os.UserHomeDir()
	if err != nil || homeDir == "" {
		homeDir = os.TempDir()
	}
	targetDir := filepath.Join(homeDir, "Downloads", appFolderName)
	if err := os.MkdirAll(targetDir, 0o755); err != nil {
		return "", err
	}

	safeName := sanitizeFilename(filename)
	destPath := filepath.Join(targetDir, safeName)
	if err := os.WriteFile(destPath, decoded, 0o644); err != nil {
		return "", err
	}

	cmd := exec.Command("explorer.exe", "/select,"+destPath)
	_ = cmd.Start()
	return destPath, nil
}

// ============================================================================
// REAL WINDOWS APPLICATION INSTALLATION (SHORTCUTS, START MENU, SEARCH, REGISTRY)
// ============================================================================
func getInstallDir() string {
	localAppData := os.Getenv("LOCALAPPDATA")
	if localAppData == "" {
		home, _ := os.UserHomeDir()
		localAppData = filepath.Join(home, "AppData", "Local")
	}
	return filepath.Join(localAppData, "Programs", appFolderName)
}

func runHiddenPowerShell(script string) {
	encoded := base64.StdEncoding.EncodeToString(encodeUTF16LE(script))
	cmd := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded)
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: createNoWindow}
	_ = cmd.Run()
}

func encodeUTF16LE(s string) []byte {
	u := syscall.StringToUTF16(s)
	if len(u) > 0 && u[len(u)-1] == 0 {
		u = u[:len(u)-1]
	}
	out := make([]byte, len(u)*2)
	for i, v := range u {
		out[i*2] = byte(v)
		out[i*2+1] = byte(v >> 8)
	}
	return out
}

func psQuote(s string) string {
	return "'" + strings.ReplaceAll(s, "'", "''") + "'"
}

func createWindowsShortcuts(installedExe, iconPath string) {
	homeDir, _ := os.UserHomeDir()
	appData := os.Getenv("APPDATA")
	desktopDir := filepath.Join(homeDir, "Desktop")
	startMenuRoot := filepath.Join(appData, "Microsoft", "Windows", "Start Menu", "Programs")
	startMenuAppDir := filepath.Join(startMenuRoot, appFolderName)
	_ = os.MkdirAll(startMenuAppDir, 0o755)

	shortcuts := []string{
		filepath.Join(desktopDir, appName+".lnk"),
		filepath.Join(startMenuAppDir, appName+".lnk"),
		filepath.Join(startMenuRoot, appName+".lnk"),
	}

	var sb strings.Builder
	sb.WriteString("$ws = New-Object -ComObject WScript.Shell\n")
	for _, lnk := range shortcuts {
		sb.WriteString("$s = $ws.CreateShortcut(" + psQuote(lnk) + ")\n")
		sb.WriteString("$s.TargetPath = " + psQuote(installedExe) + "\n")
		sb.WriteString("$s.WorkingDirectory = " + psQuote(filepath.Dir(installedExe)) + "\n")
		sb.WriteString("$s.IconLocation = " + psQuote(iconPath+",0") + "\n")
		sb.WriteString("$s.Description = " + psQuote(appTitle) + "\n")
		sb.WriteString("$s.Save()\n")
	}
	runHiddenPowerShell(sb.String())
}

func registerWindowsUninstallAndAppPaths(installedExe, installDir, iconPath string) {
	var sizeKB uint32 = 4096
	if st, err := os.Stat(installedExe); err == nil && st.Size() > 0 {
		sizeKB = uint32(st.Size() / 1024)
	}

	k, _, err := registry.CreateKey(registry.CURRENT_USER, uninstallRegKey, registry.SET_VALUE)
	if err == nil {
		defer k.Close()
		_ = k.SetStringValue("DisplayName", appName)
		_ = k.SetStringValue("DisplayVersion", appVersion)
		_ = k.SetStringValue("Publisher", appPublisher)
		_ = k.SetStringValue("DisplayIcon", iconPath)
		_ = k.SetStringValue("InstallLocation", installDir)
		_ = k.SetStringValue("UninstallString", fmt.Sprintf(`"%s" --uninstall`, installedExe))
		_ = k.SetStringValue("QuietUninstallString", fmt.Sprintf(`"%s" --uninstall --quiet`, installedExe))
		_ = k.SetStringValue("URLInfoAbout", livePortalOrigin)
		_ = k.SetStringValue("InstallDate", time.Now().Format("20060102"))
		_ = k.SetDWordValue("NoModify", 1)
		_ = k.SetDWordValue("NoRepair", 1)
		_ = k.SetDWordValue("EstimatedSize", sizeKB)
	}

	ap, _, err := registry.CreateKey(registry.CURRENT_USER, appPathsRegKey, registry.SET_VALUE)
	if err == nil {
		defer ap.Close()
		_ = ap.SetStringValue("", installedExe)
		_ = ap.SetStringValue("Path", installDir)
	}

	pngPath := filepath.Join(installDir, "sigre.png")
	aumidKey, _, err := registry.CreateKey(registry.CURRENT_USER, appUserModelReg, registry.SET_VALUE)
	if err == nil {
		defer aumidKey.Close()
		_ = aumidKey.SetStringValue("DisplayName", appName)
		if _, stErr := os.Stat(pngPath); stErr == nil {
			_ = aumidKey.SetStringValue("IconUri", pngPath)
		} else {
			_ = aumidKey.SetStringValue("IconUri", iconPath)
		}
		_ = aumidKey.SetStringValue("IconBackgroundColor", "FFE05A4F")
	}

	procSHChangeNotify.Call(shcneAssocChange, shcnfIdList, 0, 0)
}

func xmlEscape(s string) string {
	r := strings.NewReplacer(
		"&", "&amp;",
		"<", "&lt;",
		">", "&gt;",
		`"`, "&quot;",
		"'", "&apos;",
	)
	return r.Replace(s)
}

func fileURIFromPath(p string) string {
	slashed := filepath.ToSlash(p)
	if !strings.HasPrefix(slashed, "/") {
		slashed = "/" + slashed
	}
	return "file://" + slashed
}

func showWindowsToastNotification(title, body, pngPath, icoPath string) {
	safeTitle := strings.TrimSpace(title)
	if safeTitle == "" {
		safeTitle = appName
	}
	if len(safeTitle) > 120 {
		safeTitle = safeTitle[:120]
	}
	safeBody := strings.TrimSpace(body)
	if len(safeBody) > 300 {
		safeBody = safeBody[:300]
	}

	imgNode := ""
	if pngPath != "" {
		if _, err := os.Stat(pngPath); err == nil {
			imgNode = fmt.Sprintf(`<image placement="appLogoOverride" hint-crop="circle" src="%s"/>`, xmlEscape(fileURIFromPath(pngPath)))
		}
	}

	toastXML := fmt.Sprintf(
		`<toast duration="short"><visual><binding template="ToastGeneric"><text>%s</text><text>%s</text>%s</binding></visual></toast>`,
		xmlEscape(safeTitle),
		xmlEscape(safeBody),
		imgNode,
	)

	var sb strings.Builder
	sb.WriteString("try {\n")
	sb.WriteString("  [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null\n")
	sb.WriteString("  [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null\n")
	sb.WriteString("  $xml = New-Object Windows.Data.Xml.Dom.XmlDocument\n")
	sb.WriteString("  $xml.LoadXml(" + psQuote(toastXML) + ")\n")
	sb.WriteString("  $toast = [Windows.UI.Notifications.ToastNotification]::new($xml)\n")
	sb.WriteString("  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier(" + psQuote(appUserModelID) + ").Show($toast)\n")
	sb.WriteString("} catch {\n")
	sb.WriteString("  try {\n")
	sb.WriteString("    Add-Type -AssemblyName System.Windows.Forms\n")
	sb.WriteString("    Add-Type -AssemblyName System.Drawing\n")
	sb.WriteString("    $ni = New-Object System.Windows.Forms.NotifyIcon\n")
	if icoPath != "" {
		sb.WriteString("    if (Test-Path " + psQuote(icoPath) + ") { $ni.Icon = New-Object System.Drawing.Icon(" + psQuote(icoPath) + ") } else { $ni.Icon = [System.Drawing.SystemIcons]::Information }\n")
	} else {
		sb.WriteString("    $ni.Icon = [System.Drawing.SystemIcons]::Information\n")
	}
	sb.WriteString("    $ni.BalloonTipTitle = " + psQuote(safeTitle) + "\n")
	sb.WriteString("    $ni.BalloonTipText = " + psQuote(safeBody) + "\n")
	sb.WriteString("    $ni.Visible = $true\n")
	sb.WriteString("    $ni.ShowBalloonTip(5000)\n")
	sb.WriteString("    Start-Sleep -Milliseconds 5200\n")
	sb.WriteString("    $ni.Dispose()\n")
	sb.WriteString("  } catch {}\n")
	sb.WriteString("}\n")

	go runHiddenPowerShell(sb.String())
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()

	tmp := dst + ".tmp"
	out, err := os.Create(tmp)
	if err != nil {
		return err
	}
	if _, err = io.Copy(out, in); err != nil {
		out.Close()
		_ = os.Remove(tmp)
		return err
	}
	if err = out.Close(); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, dst)
}

func isPortableInvocation(selfPath string) bool {
	for _, arg := range os.Args[1:] {
		if strings.EqualFold(arg, "--portable") {
			return true
		}
	}
	base := strings.ToLower(filepath.Base(selfPath))
	return strings.Contains(base, "portable")
}

func ensureInstalledInWindows() (relaunched bool) {
	selfPath, err := os.Executable()
	if err != nil {
		return false
	}
	selfPath, _ = filepath.Abs(selfPath)
	if isPortableInvocation(selfPath) {
		return false
	}

	installDir := getInstallDir()
	installedExe := filepath.Join(installDir, appExeName)
	iconPath := filepath.Join(installDir, "sigre.ico")
	pngPath := filepath.Join(installDir, "sigre.png")
	_ = os.MkdirAll(installDir, 0o755)
	if len(embeddedIconICO) > 0 {
		_ = os.WriteFile(iconPath, embeddedIconICO, 0o644)
	}
	if len(embeddedIconPNG) > 0 {
		_ = os.WriteFile(pngPath, embeddedIconPNG, 0o644)
	}

	sameLocation := strings.EqualFold(filepath.Clean(selfPath), filepath.Clean(installedExe))
	if !sameLocation {
		if err := copyFile(selfPath, installedExe); err == nil {
			createWindowsShortcuts(installedExe, iconPath)
			registerWindowsUninstallAndAppPaths(installedExe, installDir, iconPath)
			cmd := exec.Command(installedExe, "--from-setup")
			cmd.Dir = installDir
			if err := cmd.Start(); err == nil {
				return true
			}
		}
	}

	// Self-heal shortcuts and Windows registry registration silently
	go func() {
		homeDir, _ := os.UserHomeDir()
		desktopLnk := filepath.Join(homeDir, "Desktop", appName+".lnk")
		appData := os.Getenv("APPDATA")
		startLnk := filepath.Join(appData, "Microsoft", "Windows", "Start Menu", "Programs", appFolderName, appName+".lnk")
		if _, err1 := os.Stat(desktopLnk); err1 != nil {
			createWindowsShortcuts(installedExe, iconPath)
		} else if _, err2 := os.Stat(startLnk); err2 != nil {
			createWindowsShortcuts(installedExe, iconPath)
		}
		registerWindowsUninstallAndAppPaths(installedExe, installDir, iconPath)
	}()

	return false
}

func performUninstall(quiet bool) {
	homeDir, _ := os.UserHomeDir()
	appData := os.Getenv("APPDATA")
	installDir := getInstallDir()

	_ = registry.DeleteKey(registry.CURRENT_USER, uninstallRegKey)
	_ = registry.DeleteKey(registry.CURRENT_USER, appPathsRegKey)
	_ = registry.DeleteKey(registry.CURRENT_USER, appUserModelReg)

	_ = os.Remove(filepath.Join(homeDir, "Desktop", appName+".lnk"))
	_ = os.Remove(filepath.Join(appData, "Microsoft", "Windows", "Start Menu", "Programs", appName+".lnk"))
	_ = os.RemoveAll(filepath.Join(appData, "Microsoft", "Windows", "Start Menu", "Programs", appFolderName))

	procSHChangeNotify.Call(shcneAssocChange, shcnfIdList, 0, 0)

	if !quiet {
		showInfoDialog(appName, "SIGRE Quêssua foi desinstalado com sucesso do Windows.")
	}

	// Schedule removal of install folder after this process exits
	cleanup := exec.Command("cmd.exe", "/C", fmt.Sprintf(`ping 127.0.0.1 -n 3 > nul & rmdir /S /Q "%s"`, installDir))
	cleanup.SysProcAttr = &syscall.SysProcAttr{CreationFlags: createNoWindow}
	_ = cleanup.Start()
}

// ============================================================================
// SELF-CONTAINED EMBEDDED APPLICATION SERVER (ZERO REMOTE WEBAPP/PWA)
// ============================================================================
func mimeTypeForPath(rel string) string {
	lower := strings.ToLower(rel)
	switch {
	case strings.HasSuffix(lower, ".html"), strings.HasSuffix(lower, ".htm"):
		return "text/html; charset=utf-8"
	case strings.HasSuffix(lower, ".js"), strings.HasSuffix(lower, ".mjs"):
		return "text/javascript; charset=utf-8"
	case strings.HasSuffix(lower, ".css"):
		return "text/css; charset=utf-8"
	case strings.HasSuffix(lower, ".json"):
		return "application/json; charset=utf-8"
	case strings.HasSuffix(lower, ".svg"):
		return "image/svg+xml"
	case strings.HasSuffix(lower, ".png"):
		return "image/png"
	case strings.HasSuffix(lower, ".jpg"), strings.HasSuffix(lower, ".jpeg"):
		return "image/jpeg"
	case strings.HasSuffix(lower, ".webp"):
		return "image/webp"
	case strings.HasSuffix(lower, ".ico"):
		return "image/x-icon"
	case strings.HasSuffix(lower, ".woff2"):
		return "font/woff2"
	case strings.HasSuffix(lower, ".woff"):
		return "font/woff"
	case strings.HasSuffix(lower, ".ttf"):
		return "font/ttf"
	case strings.HasSuffix(lower, ".pdf"):
		return "application/pdf"
	default:
		return "application/octet-stream"
	}
}

func listenLoopbackAppPort() (net.Listener, error) {
	ports := []int{45821, 45822, 45823, 45824, 45825, 45826, 45827, 45828, 45829}
	for _, p := range ports {
		if ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", p)); err == nil {
			return ln, nil
		}
	}
	return net.Listen("tcp", "127.0.0.1:0")
}

func startEmbeddedAppServer() (string, net.Listener) {
	subFS, err := fs.Sub(embeddedAppFS, "app")
	if err != nil {
		return "", nil
	}
	ln, err := listenLoopbackAppPort()
	if err != nil {
		return "", nil
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		reqPath := r.URL.Path
		if reqPath == "/api" || strings.HasPrefix(reqPath, "/api/") || strings.HasPrefix(reqPath, "/socket.io") {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("Cache-Control", "no-store")
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"success":false,"staticCdnMode":true,"error":"standalone_local_api_disabled"}`))
			return
		}

		cleanPath := strings.TrimPrefix(filepath.ToSlash(filepath.Clean("/"+reqPath)), "/")
		if cleanPath == "" || cleanPath == "." {
			cleanPath = "index.html"
		}

		data, readErr := fs.ReadFile(subFS, cleanPath)
		if readErr != nil {
			if !strings.Contains(filepath.Base(cleanPath), ".") {
				if idxData, idxErr := fs.ReadFile(subFS, "index.html"); idxErr == nil {
					cleanPath = "index.html"
					data = idxData
					readErr = nil
				}
			}
		}

		if readErr != nil {
			http.NotFound(w, r)
			return
		}

		w.Header().Set("Content-Type", mimeTypeForPath(cleanPath))
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if strings.HasSuffix(cleanPath, ".html") {
			w.Header().Set("Cache-Control", "no-store")
		} else {
			w.Header().Set("Cache-Control", "public, max-age=31536000")
		}
		_, _ = w.Write(data)
	})

	go func() { _ = (&http.Server{Handler: mux}).Serve(ln) }()
	return "http://" + ln.Addr().String() + "/", ln
}

// ============================================================================
// NATIVE WEBVIEW2 BRIDGE SCRIPT (WORKS ON HTTPS sigredmedoquessua.com VIA w.Bind)
// ============================================================================
func buildNativeInitScript() string {
	return fmt.Sprintf(`(function(){
  try {
    window.__SIGRE_NATIVE__ = 'windows';
    window.__SIGRE_STANDALONE_PLATFORM__ = 'exe';
    if (document.documentElement) {
      document.documentElement.classList.add('sigre-native-app');
    }

    if (!document.getElementById('sigre-native-hide-preview')) {
      var st = document.createElement('style');
      st.id = 'sigre-native-hide-preview';
      st.textContent = '#preview-env-switcher,#preview-env-switcher-expand,#navbar-admin-aplicativos-btn,#rail-admin-aplicativos,#m-admin-aplicativos{display:none!important;}';
      (document.head || document.documentElement).appendChild(st);
    }

    var openNative = function(url) {
      if (typeof url === 'string' && url.trim() && typeof window.sigreNativeOpenExternal === 'function') {
        return window.sigreNativeOpenExternal(url.trim());
      }
      return Promise.resolve(false);
    };

    var saveNative = function(arg1, arg2, mimeType) {
      if (typeof window.sigreNativeSaveFile === 'function') {
        return window.sigreNativeSaveFile(String(arg1 || ''), String(arg2 || ''), String(mimeType || 'application/octet-stream'));
      }
      return Promise.resolve({ ok: false });
    };

    var notifyNative = function(payload) {
      if (!payload || typeof payload !== 'object') {
        return Promise.resolve({ ok: false, error: 'invalid_payload' });
      }
      if (typeof window.sigreNativeNotify === 'function') {
        return window.sigreNativeNotify(
          String(payload.id || ''),
          String(payload.title || 'SIGRE Quêssua'),
          String(payload.body || ''),
          String(payload.route || '')
        );
      }
      return Promise.resolve({ ok: false, error: 'unavailable' });
    };

    window.sigreDesktop = {
      isDesktopApp: true,
      isNativeShell: true,
      isStandalone: true,
      platform: 'win32',
      nativeTarget: 'windows',
      publisher: %q,
      version: %q,
      getInfo: function() {
        if (typeof window.sigreNativeGetInfo === 'function') {
          return window.sigreNativeGetInfo();
        }
        return Promise.resolve({
          platform: 'exe',
          nativeTarget: 'windows',
          publisher: %q,
          isNativeShell: true,
          isStandalone: true,
          version: %q
        });
      },
      getPermissionStatus: function() {
        if (typeof window.sigreNativeGetPermissionStatus === 'function') {
          return window.sigreNativeGetPermissionStatus();
        }
        return Promise.resolve({
          hasNativePermissionPrompt: false,
          canOpenAppSettings: true,
          notificationsSupported: true,
          platform: 'win32'
        });
      },
      openAppSettings: function(target) {
        if (typeof window.sigreNativeOpenSettings === 'function') {
          return window.sigreNativeOpenSettings(String(target || 'notifications'));
        }
        return Promise.resolve(false);
      },
      showSystemNotification: notifyNative,
      onNotificationClick: function(cb) {
        if (typeof cb !== 'function') return function() {};
        var handler = function(ev) {
          cb((ev && ev.detail) || {});
        };
        window.addEventListener('sigre-notification-click', handler);
        return function() {
          window.removeEventListener('sigre-notification-click', handler);
        };
      },
      openExternal: openNative,
      print: function() { try { window.print(); } catch(e) {} return Promise.resolve({ ok: true }); },
      printCurrentPage: function() { try { window.print(); } catch(e) {} return Promise.resolve({ ok: true }); },
      reload: function() { window.location.reload(); },
      promoteLivePortal: function() {
        var cur = String((window.location && window.location.origin) || '').toLowerCase();
        if (cur.indexOf('sigredmedoquessua.com') !== -1) return Promise.resolve(false);
        if (typeof window.sigreNativeCheckLivePortal === 'function') {
          return window.sigreNativeCheckLivePortal().then(function(ok) {
            if (ok) {
              window.location.replace('https://sigredmedoquessua.com/?platform=exe');
              return true;
            }
            return false;
          }).catch(function() { return false; });
        }
        return Promise.resolve(false);
      },
      saveBase64File: saveNative
    };

    if (!window.__SIGRE_WIN_HOOKS__) {
      window.__SIGRE_WIN_HOOKS__ = true;

      document.addEventListener('contextmenu', function(ev) {
        var t = ev.target;
        var editable = t && t.closest ? t.closest('input,textarea,select,[contenteditable="true"],[contenteditable=""]') : null;
        var sel = window.getSelection ? String(window.getSelection()).trim() : '';
        if (!editable && !sel) {
          ev.preventDefault();
        }
      }, true);

      document.addEventListener('wheel', function(ev) {
        if (ev.ctrlKey) {
          ev.preventDefault();
        }
      }, { passive: false });

      document.addEventListener('keydown', function(ev) {
        if ((ev.ctrlKey || ev.metaKey) && (ev.key === '+' || ev.key === '-' || ev.key === '=' || ev.key === '0')) {
          ev.preventDefault();
        }
      }, true);

      var isContactOrExt = function(href) {
        if (!href) return false;
        var l = String(href).trim().toLowerCase();
        if (l.indexOf('mailto:') === 0 || l.indexOf('tel:') === 0 || l.indexOf('sms:') === 0 || l.indexOf('whatsapp:') === 0) return true;
        if (l.indexOf('https://wa.me/') === 0 || l.indexOf('http://wa.me/') === 0 || l.indexOf('https://api.whatsapp.com/') === 0 || l.indexOf('https://web.whatsapp.com/') === 0) return true;
        return false;
      };

      var isInAppOrigin = function(u) {
        var l = String(u || '').trim().toLowerCase();
        return l.indexOf('127.0.0.1') !== -1 || l.indexOf('localhost') !== -1 || l.indexOf('accounts.google.com') !== -1 || l.indexOf('.firebaseapp.com') !== -1 || l.indexOf('sigredmedoquessua.com') !== -1;
      };

      var origOpen = window.open;
      window.open = function(u, t, f) {
        if (typeof u === 'string' && u.trim()) {
          var s = u.trim();
          if (isContactOrExt(s) || (/^https?:\/\//i.test(s) && !isInAppOrigin(s))) {
            openNative(s);
            return null;
          }
        }
        return origOpen ? origOpen.apply(window, arguments) : null;
      };

      document.addEventListener('click', function(ev) {
        var el = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
        if (!el) return;
        var raw = el.getAttribute('href') || '';
        var href = el.href || raw;
        if (!href) return;

        if (href.indexOf('blob:') === 0 || href.indexOf('data:') === 0) {
          var dlName = el.getAttribute('download') || 'SIGRE-Documento.pdf';
          ev.preventDefault();
          fetch(href).then(function(r){ return r.blob(); }).then(function(b){
            var fr = new FileReader();
            fr.onloadend = function() { saveNative(String(fr.result || ''), dlName, b.type || 'application/octet-stream'); };
            fr.readAsDataURL(b);
          }).catch(function(){});
          return;
        }

        var target = (el.getAttribute('target') || '').toLowerCase();
        var otherHost = /^https?:\/\//i.test(href) && !isInAppOrigin(href);
        if (isContactOrExt(raw) || isContactOrExt(href) || (target === '_blank' && otherHost)) {
          ev.preventDefault();
          ev.stopPropagation();
          openNative(isContactOrExt(raw) ? raw : href);
        }
      }, true);
    }
  } catch (e) {}
})();`, appPublisher, appVersion, appPublisher, appVersion)
}

func applyWindowIconAndMaximize(hwnd unsafe.Pointer) {
	if hwnd == nil {
		return
	}
	hInstance, _, _ := procGetModuleHandleW.Call(0)
	hIcon, _, _ := procLoadIconW.Call(hInstance, uintptr(1))
	if hIcon != 0 {
		procSendMessageW.Call(uintptr(hwnd), wmSetIcon, iconBig, hIcon)
		procSendMessageW.Call(uintptr(hwnd), wmSetIcon, iconSmall, hIcon)
	}
	procShowWindow.Call(uintptr(hwnd), swShowMax)
}

func launchEdgeAppFallback(targetURL string) {
	candidates := []string{
		filepath.Join(os.Getenv("ProgramFiles(x86)"), "Microsoft", "Edge", "Application", "msedge.exe"),
		filepath.Join(os.Getenv("ProgramFiles"), "Microsoft", "Edge", "Application", "msedge.exe"),
		filepath.Join(os.Getenv("ProgramFiles"), "Google", "Chrome", "Application", "chrome.exe"),
	}
	dataDir := filepath.Join(os.Getenv("LOCALAPPDATA"), appFolderName, "AppProfile")
	_ = os.MkdirAll(dataDir, 0o755)
	for _, bin := range candidates {
		if bin == "" {
			continue
		}
		if _, err := os.Stat(bin); err == nil {
			cmd := exec.Command(bin, "--app="+targetURL, "--user-data-dir="+dataDir, "--new-window")
			if err := cmd.Start(); err == nil {
				_ = cmd.Wait()
				return
			}
		}
	}
	openExternalWindows(targetURL)
}

func main() {
	_, _, _ = procSetProcessDpiCtx.Call(dpiPerMonV2)
	_, _, _ = procSetCurrentAppUserModel.Call(uintptr(unsafe.Pointer(utf16Ptr(appUserModelID))))

	// Handle Windows Settings -> Apps & Features Uninstall cleanly
	isUninstall := false
	isQuiet := false
	for _, arg := range os.Args[1:] {
		if strings.EqualFold(arg, "--uninstall") {
			isUninstall = true
		}
		if strings.EqualFold(arg, "--quiet") {
			isQuiet = true
		}
	}
	if isUninstall {
		performUninstall(isQuiet)
		return
	}

	// Install into %LOCALAPPDATA%\Programs\SIGRE Quessua, create Desktop + Start Menu shortcuts & Windows Apps Registry entry
	if ensureInstalledInWindows() {
		return
	}

	dataDir := filepath.Join(os.Getenv("LOCALAPPDATA"), appFolderName, "WebView2Data")
	_ = os.MkdirAll(dataDir, 0o755)

	targetURL, embeddedLn := startEmbeddedAppServer()
	if embeddedLn != nil {
		defer embeddedLn.Close()
	}
	if targetURL == "" {
		showInfoDialog(appName, "Não foi possível iniciar os recursos internos do aplicativo SIGRE Quêssua.")
		return
	}

	w := webview2.NewWithOptions(webview2.WebViewOptions{
		Debug:     false,
		AutoFocus: true,
		DataPath:  dataDir,
		WindowOptions: webview2.WindowOptions{
			Title:  appTitle,
			Width:  1366,
			Height: 860,
			IconId: 1,
			Center: true,
		},
	})
	if w == nil {
		launchEdgeAppFallback(targetURL)
		return
	}
	defer w.Destroy()

	// Real native WebView2 IPC bindings
	installDir := getInstallDir()
	toastPngPath := filepath.Join(installDir, "sigre.png")
	toastIcoPath := filepath.Join(installDir, "sigre.ico")
	if _, err := os.Stat(toastPngPath); err != nil && len(embeddedIconPNG) > 0 {
		_ = os.MkdirAll(installDir, 0o755)
		_ = os.WriteFile(toastPngPath, embeddedIconPNG, 0o644)
	}
	if _, err := os.Stat(toastIcoPath); err != nil && len(embeddedIconICO) > 0 {
		_ = os.MkdirAll(installDir, 0o755)
		_ = os.WriteFile(toastIcoPath, embeddedIconICO, 0o644)
	}

	_ = w.Bind("sigreNativeGetInfo", func() map[string]any {
		return map[string]any{
			"platform":      "exe",
			"nativeTarget":  "windows",
			"publisher":     appPublisher,
			"isNativeShell": true,
			"isStandalone":  true,
			"version":       appVersion,
		}
	})
	_ = w.Bind("sigreNativeGetPermissionStatus", func() map[string]any {
		return map[string]any{
			"hasNativePermissionPrompt": false,
			"canOpenAppSettings":        true,
			"notificationsSupported":    true,
			"platform":                  "win32",
		}
	})
	_ = w.Bind("sigreNativeOpenSettings", func(target string) bool {
		return openWindowsSettings(target)
	})
	_ = w.Bind("sigreNativeNotify", func(_id, title, body, _route string) map[string]any {
		showWindowsToastNotification(title, body, toastPngPath, toastIcoPath)
		return map[string]any{"ok": true}
	})
	_ = w.Bind("sigreNativeOpenExternal", func(url string) bool {
		return openExternalWindows(url)
	})
	_ = w.Bind("sigreNativeSaveFile", func(arg1, arg2, _mimeType string) map[string]any {
		savedPath, err := saveBase64ToDownloads(arg1, arg2)
		if err != nil {
			return map[string]any{"ok": false, "error": err.Error()}
		}
		return map[string]any{"ok": true, "filePath": savedPath}
	})

	_ = w.Bind("sigreNativeCheckLivePortal", func() bool {
		return resolveStartupPortalURL("") != ""
	})

	startupURL := resolveStartupPortalURL(targetURL)
	applyWindowIconAndMaximize(w.Window())
	w.SetTitle(appTitle)
	w.SetSize(1366, 860, webview2.HintNone)
	w.Init(buildNativeInitScript())
	w.Navigate(startupURL)
	w.Run()
}

func resolveStartupPortalURL(fallbackURL string) string {
	client := &http.Client{Timeout: 3500 * time.Millisecond}
	probeURL := fmt.Sprintf("%s/version.json?t=%d", livePortalOrigin, time.Now().UnixMilli())
	resp, err := client.Get(probeURL)
	if err != nil {
		return fallbackURL
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fallbackURL
	}
	ct := strings.ToLower(resp.Header.Get("Content-Type"))
	if strings.Contains(ct, "application/json") || strings.Contains(ct, "text/json") {
		return livePortalOrigin + "/?platform=exe"
	}
	return fallbackURL
}
