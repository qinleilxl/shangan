"""Exercise the native timer against a disposable, loopback-only Sites Worker.

With the local bank fixtures and dependencies installed, run
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer python3 iPad/tools/test-clock-ui.py <iPad UDID>.
The app, UI test target, worker state, and Xcode project are isolated from the real app.
"""
import hashlib
import json
import plistlib
import re
import shutil
import socket
import subprocess
import sys
import tempfile
from pathlib import Path
from simulator_compat import ui_test_target, use_ipados16_fallbacks

root = Path(__file__).resolve().parents[1]
topics = sys.argv[2:] == ["--topics"]
methods = sys.argv[2:] == ["--methods"]
guest = sys.argv[2:] == ["--guest"]
offline = sys.argv[2:] in (["--offline"], ["--pack"])
pack = sys.argv[2:] == ["--pack"]
if len(sys.argv) != 2 and not (guest or offline or topics or methods):
    sys.exit("usage: python3 iPad/tools/test-clock-ui.py <iPad simulator UDID> [--guest|--offline|--pack|--topics|--methods]")
simulator = sys.argv[1]
work = Path(tempfile.mkdtemp(prefix="shangan-clock-ui-", dir="/private/tmp"))
print(f"Isolated test output {work}", flush=True)
project = work / "Shangan.xcodeproj"
project.mkdir()
pbx = project / "project.pbxproj"
source = root / "Shangan.xcodeproj" / pbx.name
data = json.loads(subprocess.check_output(["plutil", "-convert", "json", "-o", "-", str(source)]))
objs = data["objects"]
proj = objs[data["rootObject"]]
app = proj["targets"][0]
for config in objs[objs[app]["buildConfigurationList"]]["buildConfigurations"]:
    settings = objs[config]["buildSettings"]
    settings.pop("DEVELOPMENT_TEAM", None)
    settings["PRODUCT_BUNDLE_IDENTIFIER"] = "test.shangan.clock." + ("pack" if pack else "offline" if offline else "sample")
    if pack:
        settings["PRODUCT_BUNDLE_IDENTIFIER"] += "." + hashlib.sha1(work.name.encode()).hexdigest()[:10]
appsrc = work / "Shangan"
shutil.copytree(root / "Shangan", appsrc, ignore=shutil.ignore_patterns(".build"))
use_ipados16_fallbacks(appsrc)
# Bind a fresh instance of the existing test server, with no imported records.
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
origin = f"http://127.0.0.1:{port}"
tests = root.parent / "tests"
# Build the real HTTP routes in isolation. The WebKit connection page is served
# by the Worker; no published ZIP or React assets are needed for native tests.
site_root = root.parent / "sites" / "shangan"
bundle = work / "worker.mjs"
subprocess.run([
    str(site_root / "node_modules/.bin/esbuild"), "worker/index.js", "--bundle",
    "--platform=browser", "--format=esm", "--target=es2022",
    "--define:__ASSETS__={}", f"--outfile={bundle}",
], cwd=site_root, check=True)
runtime = (tests / "sites-runtime.mjs").read_text().replace("4399", str(port))
runtime = runtime.replace("../sites/shangan/dist/server/index.js", bundle.as_uri())
if offline:
    runtime = runtime.replace("      const control =", """      res.writeHead(403, {"Content-Type":"text/html"})
      return res.end("<html>Unavailable</html>")
      const control =""")
if guest:
    guest_js = work / "guest.js"
    subprocess.run([str(site_root / "node_modules/.bin/esbuild"), "web/src/guest.js", "--bundle",
                    "--platform=browser", "--format=esm", "--target=es2022", "--minify",
                    f"--outfile={guest_js}"], cwd=site_root, check=True)
    runtime = runtime.replace("  let methodRequests = 0", "  let testUser = ''\n  let methodRequests = 0")
    runtime = runtime.replace("req.headers['x-test-user'] ?? 'local-test'", "testUser")
    runtime = runtime.replace("      const control =", r"""
      if (req.url === '/guest.js') {
        res.writeHead(200, {'Content-Type':'text/javascript'})
        return res.end(await readFile(GUEST_FILE))
      }
      if (/^\/(signin|signout)-with-chatgpt/.test(req.url)) {
        testUser = req.url.startsWith('/signin') ? 'simulated-login' : ''
        res.writeHead(302, {location:'/ipad-connect'})
        return res.end()
      }
      const control =""".replace('GUEST_FILE',json.dumps(str(guest_js))))
if bundle.as_uri() not in runtime:
    sys.exit("Check the test Worker import.")
if f".listen({port}, '127.0.0.1'" not in runtime:
    sys.exit("Check the isolated Sites fixture before running the simulator.")

# Keep all requests inside the loopback fixture, including WebKit API calls.
models = appsrc / "Models.swift"
site = appsrc / "Site.swift"
theme = appsrc / "Theme.swift"
host = re.search(r'static let origin = "(https://[^/"]+)"', models.read_text()).group(1)
if models.read_text().count(host) != 1 or site.read_text().count('url.scheme == "https"') < 2:
    sys.exit("Check the app origin and WebKit guards before running UI tests.")
models.write_text(models.read_text().replace(host, origin))
site.write_text(site.read_text().replace('url.scheme == "https"', 'url.scheme == "http"'))
theme.write_text(theme.read_text().replace(" https://fb.fenbike.cn https://fb.fbstatic.cn", ""))
if any(host in f.read_text() for f in appsrc.glob("*.swift")):
    sys.exit("Production host found in isolated copy.")
(work / "ClockUI.swift").write_text(
    (root / "Tests" / "ClockUI.swift").read_text().replace("__CLOCK_ORIGIN__", origin)
)


def add(keyname, isa, **fields):
    key = hashlib.sha1(("test:" + keyname).encode()).hexdigest()[:24].upper()
    objs[key] = dict(isa=isa, **fields)
    return key


if pack:
    shutil.copyfile(root.parent / "data/offline/Shangan.bank", work / "Shangan.bank")
    file = add("bank", "PBXFileReference", lastKnownFileType="file", path="Shangan.bank", sourceTree="<group>")
    objs[proj["mainGroup"]]["children"].append(file)
    resource = add("bankbuild","PBXBuildFile", fileRef=file)
    for k in objs[app]["buildPhases"]:
        if objs[k]["isa"] == "PBXResourcesBuildPhase": objs[k]["files"].append(resource)
    # Substitute just the system picker in this test target. The actual importer,
    # file validation, update confirmation, WebKit bridge and reload are unchanged.
    picker = appsrc / "App.swift"
    code = picker.read_text()
    code = code.replace("importing = true", 'accept(.success(Bundle.main.url(forResource: "Shangan", withExtension: "bank")!))')
    picker.write_text(code.replace("          site.start()", "          pen.finger = true\n          site.start()"))
elif not offline and not guest:
    # Other test suites intentionally exercise the online library.
    site.write_text(site.read_text().replace('if online || hasBank { connect() }', 'if !hasBank { useOnline() }'))
    entry = appsrc / "App.swift"
    entry.write_text(entry.read_text().replace("          site.start()",
        '          pen.finger = ProcessInfo.processInfo.environment["METHOD_INK"] == "1"\n          site.start()'))

# Expose the live notebook size only in this disposable test build. Undo
# history intentionally starts empty after relaunch, even on a saved page.
workspace = appsrc / "Workspace.swift"
workspace.write_text(workspace.read_text().replace(
    '.accessibilityIdentifier("ink.undo")',
    '.accessibilityIdentifier("ink.undo").accessibilityValue(Text(String(notes.strokes.count)))'))

ref = add("file", "PBXFileReference", lastKnownFileType="sourcecode.swift",
          path="ClockUI.swift", sourceTree="<group>")
objs[proj["mainGroup"]]["children"].append(ref)
product = add("product", "PBXFileReference", explicitFileType="wrapper.cfbundle",
              path="ClockUI.xctest", sourceTree="BUILT_PRODUCTS_DIR")
objs[proj["productRefGroup"]]["children"].append(product)
build = add("build", "PBXBuildFile", fileRef=ref)
phase = add("sources", "PBXSourcesBuildPhase", buildActionMask="2147483647",
            files=[build], runOnlyForDeploymentPostprocessing="0")
configs = []
runner_target = ui_test_target()
for mode in ("Debug", "Release"):
    settings = dict(
        GENERATE_INFOPLIST_FILE="YES", PRODUCT_BUNDLE_IDENTIFIER="test.shangan.clock.ui",
        PRODUCT_NAME="ClockUI", SDKROOT="iphonesimulator", TARGETED_DEVICE_FAMILY="2",
        TEST_TARGET_NAME="Shangan", SWIFT_VERSION="5.0", IPHONEOS_DEPLOYMENT_TARGET=runner_target,
    )
    configs.append(add("ui" + mode, "XCBuildConfiguration", name=mode, buildSettings=settings))
config_list = add("list", "XCConfigurationList", buildConfigurations=configs,
                  defaultConfigurationIsVisible="0", defaultConfigurationName="Debug")
dep = add("dep", "PBXTargetDependency", target=app)
ui = add("ui", "PBXNativeTarget", name="ClockUI", buildConfigurationList=config_list,
         productReference=product, buildPhases=[phase], buildRules=[], dependencies=[dep],
         productName="ClockUI", productType="com.apple.product-type.bundle.ui-testing")
proj["targets"].append(ui)
proj["attributes"].setdefault("TargetAttributes", {})[ui] = {"TestTargetID": app}
pbx.write_bytes(plistlib.dumps(data))
schemes = project / "xcshareddata" / "xcschemes"
schemes.mkdir(parents=True)


def link(key, name, product):
    return (f'<BuildableReference BuildableIdentifier="primary" BlueprintIdentifier="{key}" '
            f'BlueprintName="{name}" BuildableName="{product}" '
            'ReferencedContainer="container:Shangan.xcodeproj"/>')


appref = link(app, "Shangan", "Shangan.app")
uiref = link(ui, "ClockUI", "ClockUI.xctest")
(schemes / "Clock.xcscheme").write_text(f'''<?xml version="1.0" encoding="UTF-8"?>
<Scheme version="1.7"><BuildAction parallelizeBuildables="YES" buildImplicitDependencies="YES"><BuildActionEntries>
<BuildActionEntry buildForTesting="YES" buildForRunning="YES">{appref}</BuildActionEntry>
<BuildActionEntry buildForTesting="YES" buildForRunning="NO">{uiref}</BuildActionEntry>
</BuildActionEntries></BuildAction>
<TestAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.DebuggerFoundation.Launcher.LLDB">
<Testables><TestableReference skipped="NO" parallelizable="NO">{uiref}</TestableReference></Testables>
<MacroExpansion>{appref}</MacroExpansion></TestAction></Scheme>''')

cmd = [
    "xcodebuild", "test", "-project", str(project), "-scheme", "Clock",
    "-configuration", "Debug", "-destination", f"platform=iOS Simulator,id={simulator}",
    "-parallel-testing-enabled", "NO", "-derivedDataPath", str(work / "build"),
    "-resultBundlePath", str(work / "Clock.xcresult"), "ONLY_ACTIVE_ARCH=YES",
]
if topics:
    for case in ("testSelectedTopicQuestions", "testTopicDeduplicatedCount", "testSubskillPractice"):
        cmd.append("-only-testing:ClockUI/ClockUI/" + case)
elif methods:
    for case in ("testPracticeMethods", "testNumberedMethodSearch", "testMethodSidebarDoesNotReopenPractice",
                 "testTopicReportRoundTrip"):
        cmd.append("-only-testing:ClockUI/ClockUI/" + case)
elif pack:
    cmd.append("-only-testing:ClockUI/ClockUI/testImportAndRefresh")
elif offline:
    cmd.append("-only-testing:ClockUI/ClockUI/testOfflineStorage")
elif guest:
    cmd.append("-only-testing:ClockUI/ClockUI/testGuestStorageAndMerge")
else:
    cmd.append("-skip-testing:ClockUI/ClockUI/testGuestStorageAndMerge")
    cmd.append("-skip-testing:ClockUI/ClockUI/testOfflineStorage")
    cmd.append("-skip-testing:ClockUI/ClockUI/testImportAndRefresh")
worker = subprocess.Popen(
    ["node", "--input-type=module", "-", "--serve", "--blank"], cwd=tests,
    stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
)
try:
    worker.stdin.write(runtime)
    worker.stdin.close()
    if origin not in worker.stdout.readline():
        sys.exit("Could not start isolated Sites worker.")
    with (work / "xcode.log").open("w") as log:
        run = subprocess.run(cmd, stdout=log, stderr=subprocess.STDOUT)
finally:
    worker.terminate()
    worker.wait()
for line in (work / "xcode.log").read_text().splitlines():
    if "GUEST " in line or "CLOCK " in line or "METHOD " in line or "error:" in line or "** TEST" in line:
        print(line[:320])
sys.exit(run.returncode)
