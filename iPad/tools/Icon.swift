import Foundation

// Export the same full-resolution artwork that Xcode installs on the home screen.
let source = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
  .appendingPathComponent("Shangan/Assets.xcassets/AppIcon.appiconset/AppIcon.png")
let destination = URL(fileURLWithPath: CommandLine.arguments[1])
if source.standardizedFileURL != destination.standardizedFileURL {
  try Data(contentsOf: source).write(to: destination, options: .atomic)
}
