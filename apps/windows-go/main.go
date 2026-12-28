//go:build windows

package main

import (
	_ "embed"
	"encoding/base64"
	"fmt"
	"io"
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
	uninstallRegKey  = `Software\Microsoft\Windows\CurrentVersion\Uninstall\SigreQuessua`
	appPathsRegKey   = `Software\Microsoft\Windows\CurrentVersion\App Paths\SIGRE-Quessua.exe`
	livePortalOrigin = "https://sigredmedoquessua.com"
	liveEntryURL     = "https://sigredmedoquessua.com/?platform=exe"
)

//go:embed icon.ico
var embeddedIconICO []byte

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
	ret, _, _ := procShellExecuteW.Call(
		0,
		uintptr(unsafe.Pointer(utf16Ptr("open"))),
		uintptr(unsafe.Pointer(utf16Ptr(u))),
		0,
		0,
		swShowNormal,
	)
	return ret > 32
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

	procSHChangeNotify.Call(shcneAssocChange, shcnfIdList, 0, 0)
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
	_ = os.MkdirAll(installDir, 0o755)
	if len(embeddedIconICO) > 0 {
		_ = os.WriteFile(iconPath, embeddedIconICO, 0o644)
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
// LIVE PORTAL REACHABILITY + OFFLINE FALLBACK SERVER
// ============================================================================
func isLivePortalReachable() bool {
	client := &http.Client{Timeout: 3500 * time.Millisecond}
	resp, err := client.Head(livePortalOrigin)
	if err != nil {
		return false
	}
	resp.Body.Close()
	return resp.StatusCode >= 200 && resp.StatusCode < 500
}

const offlineHTML = `<!DOCTYPE html>
<html lang="pt">
<head>
<meta charset="UTF-8" />
<title>SIGRE Quêssua</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: "Segoe UI", system-ui, sans-serif; background: #F2F2F7; color: #1F1F1F; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px; }
  .card { width: 100%; max-width: 420px; background: #fff; border: 1px solid #E1E3E8; border-radius: 20px; padding: 36px 28px; text-align: center; }
  .logo { width: 56px; height: 56px; margin: 0 auto 18px; border-radius: 16px; background: #FDECEB; display: flex; align-items: center; justify-content: center; }
  h1 { font-size: 21px; font-weight: 700; margin-bottom: 10px; }
  p { font-size: 14px; color: #5F6368; line-height: 1.55; margin-bottom: 24px; }
  button { width: 100%; height: 44px; border: none; border-radius: 999px; background: #f75142; color: #fff; font-size: 14px; font-weight: 600; cursor: pointer; }
  button:hover { background: #e04133; }
  .status { font-size: 12px; color: #6E6E73; margin-top: 14px; }
</style>
</head>
<body>
  <div class="card">
    <div class="logo">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="#f75142"><path d="M12.5 2C12.5 2 18 6.4 18 12.2C18 16.4 15.1 20 11.4 20.8C12.5 19.6 13.1 18.1 13.1 16.5C13.1 14 11.4 11.8 11.4 11.8C11.4 11.8 10.7 13.6 9.5 14.7C8.4 13.6 7.8 12.1 8.1 10.3C6.8 11.6 6 13.4 6 15.3C6 18.8 8.7 21.6 12 22C16.2 21.5 19.5 17.8 19.5 13.1C19.5 7.4 14.7 3.2 12.5 2Z"/></svg>
    </div>
    <h1>Sem ligação à internet</h1>
    <p>O SIGRE Quêssua precisa de ligação à internet para sincronizar em tempo real com a base de dados e receber atualizações automáticas do portal.</p>
    <button type="button" onclick="retry()">Tentar novamente</button>
    <div class="status" id="st">A verificar ligação automaticamente...</div>
  </div>
  <script>
    function retry() {
      var el = document.getElementById('st');
      if (el) el.textContent = 'A ligar a sigredmedoquessua.com...';
      window.location.href = 'https://sigredmedoquessua.com/?platform=exe';
    }
    window.addEventListener('online', retry);
    setInterval(function(){ if (navigator.onLine) retry(); }, 5000);
  </script>
</body>
</html>`

func startOfflineFallbackServer() (string, net.Listener) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return "", nil
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write([]byte(offlineHTML))
	})
	go func() { _ = (&http.Server{Handler: mux}).Serve(ln) }()
	return "http://" + ln.Addr().String(), ln
}

// ============================================================================
// NATIVE WEBVIEW2 BRIDGE SCRIPT (WORKS ON HTTPS sigredmedoquessua.com VIA w.Bind)
// ============================================================================
func buildNativeInitScript() string {
	return fmt.Sprintf(`(function(){
  try {
    window.__SIGRE_NATIVE__ = 'windows';
    window.__SIGRE_STANDALONE_PLATFORM__ = 'exe';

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

    window.sigreDesktop = {
      isDesktopApp: true,
      isNativeShell: true,
      isStandalone: false,
      platform: 'win32',
      nativeTarget: 'windows',
      publisher: %q,
      version: %q,
      openExternal: openNative,
      print: function() { try { window.print(); } catch(e) {} return Promise.resolve({ ok: true }); },
      printCurrentPage: function() { try { window.print(); } catch(e) {} return Promise.resolve({ ok: true }); },
      reload: function() { window.location.reload(); },
      saveBase64File: saveNative
    };

    if (!window.__SIGRE_WIN_HOOKS__) {
      window.__SIGRE_WIN_HOOKS__ = true;
      var isContactOrExt = function(href) {
        if (!href) return false;
        var l = String(href).trim().toLowerCase();
        if (l.indexOf('mailto:') === 0 || l.indexOf('tel:') === 0 || l.indexOf('sms:') === 0 || l.indexOf('whatsapp:') === 0) return true;
        if (l.indexOf('https://wa.me/') === 0 || l.indexOf('http://wa.me/') === 0 || l.indexOf('https://api.whatsapp.com/') === 0 || l.indexOf('https://web.whatsapp.com/') === 0) return true;
        return false;
      };

      var origOpen = window.open;
      window.open = function(u, t, f) {
        if (typeof u === 'string' && u.trim()) {
          var s = u.trim();
          if (isContactOrExt(s) || (/^https?:\/\//i.test(s) && s.toLowerCase().indexOf('sigredmedoquessua.com') === -1)) {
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
        var otherHost = /^https?:\/\//i.test(href) && href.toLowerCase().indexOf('sigredmedoquessua.com') === -1;
        if (isContactOrExt(raw) || isContactOrExt(href) || (target === '_blank' && otherHost)) {
          ev.preventDefault();
          ev.stopPropagation();
          openNative(isContactOrExt(raw) ? raw : href);
        }
      }, true);
    }
  } catch (e) {}
})();`, appPublisher, appVersion)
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

	targetURL := liveEntryURL
	var offlineLn net.Listener
	if !isLivePortalReachable() {
		offlineURL, ln := startOfflineFallbackServer()
		if offlineURL != "" {
			targetURL = offlineURL
			offlineLn = ln
		}
	}
	if offlineLn != nil {
		defer offlineLn.Close()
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

	// Real native WebView2 IPC bindings (works over HTTPS sigredmedoquessua.com with zero CORS issues)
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

	applyWindowIconAndMaximize(w.Window())
	w.SetTitle(appTitle)
	w.SetSize(1366, 860, webview2.HintNone)
	w.Init(buildNativeInitScript())
	w.Navigate(targetURL)
	w.Run()
}
