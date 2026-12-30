// swiftc -parse-as-library Shangan/Models.swift Tests/ExamYear.swift -o /private/tmp/shangan-years
import Foundation

@main struct ExamYearTests {
  static func main() {
    let selection = ExamYear.lastFive.toggling(2024).toggling(2026)
    precondition(selection.value == "2026,2024" && selection.title == "2026、2024")
    let range = 2020...2027
    precondition(range.filter { selection.contains($0, latest: 2027) } == [2024, 2026])
    precondition(range.filter { ExamYear.lastThree.contains($0, latest: 2026) } == [2024, 2025, 2026])
    precondition(range.filter { ExamYear.lastFive.contains($0, latest: 2027) } == [2023, 2024, 2025, 2026, 2027])
    precondition(selection.toggling(2026).toggling(2024) == .all)
    precondition(ExamYear.all.value == "")
    precondition(ExamYear.lastThree.toggling(2020).value == "2020")
    let path = Service.path("/api/subsets", ["year": selection.value])
    precondition(URLComponents(string: path)?.queryItems?.first?.value == "2026,2024")
    print("Passed year presets, multiple years, deselection and query serialization")
  }
}
