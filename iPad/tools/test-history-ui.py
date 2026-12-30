"""Use an isolated simulator target and the real sheet, buttons and recognizers.

Run with DEVELOPER_DIR set to Xcode and pass the iPad simulator UDID as the
only argument. The source project, signing settings and hosted data are untouched.
"""
import hashlib
import json
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from simulator_compat import ui_test_target, use_ipados16_fallbacks

root = Path(__file__).resolve().parents[1]
if len(sys.argv) != 2:
    sys.exit("usage: python3 iPad/tools/test-history-ui.py <iPad simulator UDID>")
simulator = sys.argv[1]
work = Path(tempfile.mkdtemp(prefix="shangan-history-ui-", dir="/private/tmp"))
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
    settings["PRODUCT_BUNDLE_IDENTIFIER"] = "test.shangan.history.sample"
appsrc = work / "Shangan"
shutil.copytree(root / "Shangan", appsrc, ignore=shutil.ignore_patterns(".build", ".swiftpm"))
use_ipados16_fallbacks(appsrc)
shutil.copyfile(root / "Tests" / "HistoryUI.swift", work / "HistoryUI.swift")
# A fresh local-only notebook on each launch, with no login and no cloud calls.
entry = appsrc / "App.swift"
text = entry.read_text()
if text.count("          site.start()") != 1:
    sys.exit("Could not isolate the offline sample. Check App.swift before running UI tests.")
entry.write_text(text.replace("          site.start()", """          pen.finger = ProcessInfo.processInfo.environment["HISTORY_FINGER_DRAWING"] == "1"
          pen.nib = .monoline
          pen.color = "#F50056"
          pen.thickness = 7
          if ProcessInfo.processInfo.environment["HISTORY_VERSIONS"] == "1" {
            site.connected = true
            app.present(Sample.finished(Sample.fresh()))
            app.reporting = false
          } else { app.sample() }""").replace("if connected && !app.localPractice", "if false && connected && !app.localPractice"))
site = appsrc / "Site.swift"
marker = "  func send<T: Decodable>(_ path: String, data: Data?) async throws -> T {"
stub = """
    if ProcessInfo.processInfo.environment["HISTORY_VERSIONS"] == "1" {
      if path.hasPrefix("/api/ink-history?") {
        let q = Sample.solved[0]
        // Exercise compatibility with the old response that includes blank attempts.
        let attempts = ["current","previous","earliest"].enumerated().map { i, key in
          InkAttempt(id: key, title: "Test", started: Double(100000 - 10000 * i), number: 1, wrong: true)
        }
        let item = attempts.first { path.contains("attempt=" + $0.id) }!
        let answer = item.id == "current" ? "A" : (item.id == "previous" ? "B" : "C")
        return Exam(id: item.id, title: "Test", mode: "inkHistory",
          started: 1, deadline: nil, ended: 2, serverNow: 3, pos: 0, questions: [q],
          answers: [q.id: answer], marks: [:], correct: 0, reviewAttempts: attempts) as! T
      }
      if path.hasPrefix("/api/ink?") {
        let stroke = Stroke(id:"old",tool:"pen",color:"#F50056",width:7,area:"page",
          points:[[0.2,0.2,0.8],[0.55,0.5,0.8]],aspect:1.0)
        let empty = path.contains("id=current") || ProcessInfo.processInfo.environment["HISTORY_EMPTY"] == "1"
        return InkSnapshot(revision:"test",strokes:empty ? [] : [stroke]) as! T
      }
      throw CloudError(status:400,message:"Unexpected test request")
    }
"""
site.write_text(site.read_text().replace(marker, marker + stub))
study = appsrc / "Study.swift"
sample = study.read_text()
if sample.count('id: "pencil-practice",') != 1:
    sys.exit("Could not isolate notebook storage. Check Study.swift before running UI tests.")
study.write_text(sample.replace('id: "pencil-practice",', 'id: ProcessInfo.processInfo.environment["HISTORY_VERSIONS"] == "1" ? "current" : UUID().uuidString,'))

# XCUITest sends direct contacts. In one dedicated launch, let only this
# disposable simulator copy classify them as Pencil. Keep every recognizer,
# including the real, enabled option tap, and all answer-selection rules.
surface = appsrc / "InkSurface.swift"
code = surface.read_text()
gate = "allowedTouchTypes = [NSNumber(value: source.rawValue)]"
if code.count(gate) != 1 or "touch.type == source" not in code:
    sys.exit("Check the simulator input boundary after editing InkGesture.")
code = re.sub(r"\.type\b", ".historyInputType", code)
code = code.replace(gate, """let inputSource = UITouch.historyProxy && source == .pencil ? UITouch.TouchType.direct : source
      allowedTouchTypes = [NSNumber(value: inputSource.rawValue)]""")
surface.write_text(code + """
#if targetEnvironment(simulator)
private extension UITouch {
  static let historyProxy = ProcessInfo.processInfo.environment["HISTORY_PENCIL_PROXY"] == "1"
  var historyInputType: UITouch.TouchType {
    Self.historyProxy && type == .direct ? .pencil : type
  }
}
#endif
""")


def add(keyname, isa, **fields):
    key = hashlib.sha1(("test:" + keyname).encode()).hexdigest()[:24].upper()
    objs[key] = dict(isa=isa, **fields)
    return key


ref = add("file", "PBXFileReference", lastKnownFileType="sourcecode.swift",
          path="HistoryUI.swift", sourceTree="<group>")
objs[proj["mainGroup"]]["children"].append(ref)
product = add("product", "PBXFileReference", explicitFileType="wrapper.cfbundle",
              path="HistoryUI.xctest", sourceTree="BUILT_PRODUCTS_DIR")
objs[proj["productRefGroup"]]["children"].append(product)
build = add("build", "PBXBuildFile", fileRef=ref)
phase = add("sources", "PBXSourcesBuildPhase", buildActionMask="2147483647",
            files=[build], runOnlyForDeploymentPostprocessing="0")
configs = []
runner_target = ui_test_target()
for mode in ("Debug", "Release"):
    settings = dict(
        GENERATE_INFOPLIST_FILE="YES", PRODUCT_BUNDLE_IDENTIFIER="test.shangan.history.ui",
        PRODUCT_NAME="HistoryUI", SDKROOT="iphonesimulator", TARGETED_DEVICE_FAMILY="2",
        TEST_TARGET_NAME="Shangan", SWIFT_VERSION="5.0", IPHONEOS_DEPLOYMENT_TARGET=runner_target,
    )
    configs.append(add("ui" + mode, "XCBuildConfiguration", name=mode, buildSettings=settings))
config_list = add("list", "XCConfigurationList", buildConfigurations=configs,
                  defaultConfigurationIsVisible="0", defaultConfigurationName="Debug")
dep = add("dep", "PBXTargetDependency", target=app)
ui = add("ui", "PBXNativeTarget", name="HistoryUI", buildConfigurationList=config_list,
         productReference=product, buildPhases=[phase], buildRules=[], dependencies=[dep],
         productName="HistoryUI", productType="com.apple.product-type.bundle.ui-testing")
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
uiref = link(ui, "HistoryUI", "HistoryUI.xctest")
(schemes / "History.xcscheme").write_text(f'''<?xml version="1.0" encoding="UTF-8"?>
<Scheme version="1.7"><BuildAction parallelizeBuildables="YES" buildImplicitDependencies="YES"><BuildActionEntries>
<BuildActionEntry buildForTesting="YES" buildForRunning="YES">{appref}</BuildActionEntry>
<BuildActionEntry buildForTesting="YES" buildForRunning="NO">{uiref}</BuildActionEntry>
</BuildActionEntries></BuildAction>
<TestAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.DebuggerFoundation.Launcher.LLDB">
<Testables><TestableReference skipped="NO" parallelizable="NO">{uiref}</TestableReference></Testables>
<MacroExpansion>{appref}</MacroExpansion></TestAction></Scheme>''')

cmd = [
    "xcodebuild", "test", "-project", str(project), "-scheme", "History",
    "-configuration", "Debug", "-destination", f"platform=iOS Simulator,id={simulator}",
    "-parallel-testing-enabled", "NO", "-derivedDataPath", str(work / "build"),
    "-resultBundlePath", str(work / "History.xcresult"), "ONLY_ACTIVE_ARCH=YES",
]
with (work / "xcode.log").open("w") as log:
    run = subprocess.run(cmd, stdout=log, stderr=subprocess.STDOUT)
for line in (work / "xcode.log").read_text().splitlines():
    if "HISTORY " in line or "error:" in line or "** TEST" in line:
        print(line[:320])
sys.exit(run.returncode)
