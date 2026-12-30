import Foundation

@main struct EraserTests {
  static func main() throws {
    let layout = PaperLayout(
      size: CGSize(width: 200, height: 600),
      blocks: ["stem": CGRect(x: 20, y: 10, width: 80, height: 20)])
    let pen = Stroke(
      id: "ink", tool: "fountainPen", color: "#141515", width: 2, area: "page",
      points: [[0, 0.5, 0], [1, 0.5, 1]], pattern: "dashed", aspect: 0.75,
      tip: 0.75, sensitivity: 0.25)
    let marker = Stroke(
      id: "highlight", tool: "marker", color: "#FFD440", width: 20, area: "page",
      points: pen.points, aspect: pen.aspect)
    let hidden = Stroke(
      id: "hidden", tool: "marker", color: "#FFD440", width: 20, area: "analysis",
      points: pen.points)
    let swipe = [CGPoint(x: 100, y: 0), CGPoint(x: 100, y: 150)]
    let material = PaperLayout(size: layout.size, blocks: [:], materialOnly: true)
    let materialLine = Stroke(
      id: "material", tool: "pen", color: pen.color, width: 2, area: "material", points: pen.points)
    precondition(material.anchor(for: swipe).0 == "material")
    precondition(layout.rect(for: materialLine) == nil && material.rect(for: pen) == nil)
    precondition(material.rect(for: materialLine) == material.bounds)
    let erased = InkEraser.erase([pen, materialLine], layout: material, path: [CGPoint(x: 100, y: 300)],
      diameter: 18, style: .stroke, highlighterOnly: false)
    precondition(erased == [pen])
    func erase(
      _ lines: [Stroke], _ style: EraserStyle, _ path: [CGPoint], only: Bool = false
    ) -> [Stroke] {
      InkEraser.erase(
        lines, layout: layout, path: path, diameter: 18, style: style, highlighterOnly: only)
    }
    let untouched = [pen, marker, hidden]
    for style in EraserStyle.allCases {
      precondition(erase(untouched, style, []) == untouched)
      precondition(erase(untouched, style, [CGPoint(x: 100, y: 96)]) == untouched)
      let only = erase(untouched, style, swipe, only: true)
      precondition(only.first == pen && only.last == hidden)
      precondition(only.count == (style == .stroke ? 2 : 4))
      let edge = CGPoint(x: 100, y: 93)
      precondition(erase([pen], style, [edge]) == [pen])
      precondition(erase([marker], style, [edge]) != [marker])
    }
    precondition(erase(untouched, .stroke, swipe) == [hidden])
    let pieces = erase([pen], .precision, swipe)
    precondition(pieces.count == 2 && Set(pieces.map(\.id) + [pen.id]).count == 3)
    precondition(pieces[0].points == [[0, 0.5, 0], [0.45, 0.5, 0.45]])
    precondition(pieces[1].points == [[0.55, 0.5, 0.55], [1, 0.5, 1]])
    for piece in pieces {
      var original = piece
      original.id = pen.id
      original.points = pen.points
      precondition(original == pen)
    }
    let bytes = try JSONEncoder().encode(pieces)
    let decoded = try JSONDecoder().decode([Stroke].self, from: bytes)
    precondition(decoded == pieces)
    let diagonal = [CGPoint(x: 0, y: -25), CGPoint(x: 200, y: 175)]
    let diagonalCut = erase([pen], .precision, diagonal)
    precondition(diagonalCut[0].points.last == [0.42929, 0.5, 0.42929])
    precondition(diagonalCut[1].points.first == [0.57071, 0.5, 0.57071])
    let across = [
      CGPoint(x: 150, y: 0), CGPoint(x: 150, y: 140), CGPoint(x: 50, y: 140),
      CGPoint(x: 50, y: 0), CGPoint(x: 50, y: 140),
    ]
    let twice = erase([pen], .standard, across)
    precondition(twice.count == 3)
    precondition(twice[1].points == [[0.3495, 0.5, 0.3495], [0.6505, 0.5, 0.6505]])
    let local = [CGPoint(x: 100, y: 75)]
    let standard = erase([pen], .standard, local)
    precondition(standard.count == 2 && standard[0].points.last![0] < pieces[0].points.last![0])
    precondition(standard[1].points.first![0] > pieces[1].points.first![0])
    let parallel = Stroke(
      id: "untouched", tool: "pen", color: pen.color, width: 2, area: "page",
      points: [[0, 0.6, 0.5], [1, 0.6, 0.5]], aspect: 0.75)
    let crossing = Stroke(
      id: "crossing", tool: "pen", color: pen.color, width: 2, area: "page",
      points: [[0.57, 0.1, 0.5], [0.57, 0.8, 0.5]], aspect: 0.75)
    let bounded = erase([pen, parallel, crossing], .standard, local)
    precondition(bounded.count == 4 && bounded[1].points.first![0] == 0.57)
    precondition(bounded[2] == parallel && bounded[3] == crossing)
    let corner = Stroke(
      id: "corner", tool: "pen", color: pen.color, width: 2, area: "page",
      points: [[0, 0.5, 0.5], [0.57, 0.5, 0.5], [0.57, 0.85, 0.5]], aspect: 0.75)
    precondition(erase([corner], .standard, local)[1].points.first! == [0.57, 0.5, 0.5])
    let nearEdge = [CGPoint(x: 12, y: 75)]
    precondition(erase([pen], .precision, nearEdge).count == 2)
    precondition(erase([pen], .standard, nearEdge).count == 1)
    let tap = CGPoint(x: 60, y: 20)
    var dot = Stroke(
      id: "dot", tool: "pen", color: pen.color, width: 2, area: "stem",
      points: [[0.5, 0.5, 0.6]])
    precondition(erase([dot], .precision, [tap]).isEmpty)
    precondition(erase([dot], .precision, swipe) == [dot])
    dot.points += dot.points
    precondition(erase([dot], .standard, [tap, tap]).isEmpty)
    dot.points = [[0, 0.5, 0.2], [0.2, 0.5, 0.7], [0.5, 0.5, 0.6], [1, 0.5, 0.2]]
    dot.sensitivity = 0
    let anchored = erase([dot], .precision, [tap])
    precondition(anchored[0].points == [[0, 0.5, 0.2], [0.2, 0.5, 0.7], [0.375, 0.5, 0.64167]])
    precondition(anchored[1].points == [[0.625, 0.5, 0.5], [1, 0.5, 0.2]])
    var broad = Stroke(
      id: "wide-dot", tool: "pen", color: "#000000", width: 8, area: "stem",
      points: [[0.5, 0.5, 1]], sensitivity: 1)
    let justAside = [CGPoint(x: 75, y: 20)]
    precondition(erase([broad], .stroke, justAside).isEmpty)
    broad.points = [[0.5, 0.5, 0.01]]
    precondition(erase([broad], .stroke, justAside) == [broad])
    print(
      "Eraser tests passed: three modes, sparse swipes, caps, anchors, pressure, IDs, highlighter filter."
    )
  }
}
