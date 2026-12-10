"""Apply the December Event Companion geometry to battlefield.json.

Pass the locally saved Rapid Ingress terrain and measurements scripts. Their
fingerprints and the matching GW pages are recorded in the layout review.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path


ROOT = Path(__file__).resolve().parents[3]
REVIEW_DIR = ROOT / 'tools/roster-data/40k'
EDGES = ('left', 'right', 'top', 'bottom')


def read_json(path):
    return json.loads(path.read_text())


def read_snapshot(path, key, fingerprint):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != fingerprint:
        raise ValueError(f'Snapshot fingerprint mismatch: {path}')
    return json.JSONDecoder().raw_decode(data.decode().split(f'const {key} = ', 1)[1])[0]


def round_point(x, y):
    return [round(x, 2), round(y, 2)]


def board_point(x, y):
    # Rapid Ingress uses the PDF's transverse axis. WarpHub's map flips it.
    return round_point(x, 44 - y)


def segment_distance(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = dx * dx + dy * dy
    t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) if length else 0
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def simplify(points, tolerance=0.08):
    if len(points) <= 4:
        return points
    distance, i = max((segment_distance(p, points[0], points[-1]), i) for i, p in enumerate(points[1:-1], 1))
    if distance <= tolerance:
        return [points[0], points[-1]]
    return simplify(points[:i + 1], tolerance)[:-1] + simplify(points[i:], tolerance)


def contains(poly, point):
    x, y = point
    hits = 0
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            hits += 1
    return hits % 2 == 1


def boundary_distance(poly, point):
    return min(segment_distance(point, a, b) for a, b in zip(poly, poly[1:] + poly[:1]))


def distance_to_edge(point, edge):
    x, y = point
    return dict(zip(EDGES, (x, 60 - x, y, 44 - y)))[edge]


def convert_guides(lines, areas):
    guides = []
    for x1, y1, x2, y2 in lines:
        a, b = board_point(x1, y1), board_point(x2, y2)
        axis_edges = EDGES[:2] if abs(a[1] - b[1]) < 0.2 else EDGES[2:] if abs(a[0] - b[0]) < 0.2 else ()
        candidates = [
            (distance_to_edge(start, edge), edge, end)
            for start, end in ((a, b), (b, a)) for edge in axis_edges
            if abs(distance_to_edge(start, edge)) <= 0.25
        ]
        if not candidates:
            continue  # WarpHub guides are measured from a board edge.
        _, edge, at = min(candidates, key=lambda x: abs(x[0]))
        distance, piece = min((boundary_distance(poly, at), i) for i, poly in areas)
        if distance <= 0.8:
            guides.append({'edge': edge, 'piece': piece, 'at': at, 'd': round(distance_to_edge(at, edge), 2)})
    return guides


def pieces_for(source):
    features_by_area = {}
    for item in source['terrain']:
        if item.get('feature'):
            features_by_area.setdefault(item['areaId'], []).append(item)
    pieces = []
    areas = []
    for base in (item for item in source['terrain'] if item.get('base')):
        features = features_by_area.pop(base['areaId'], [])
        poly = simplify([board_point(p['x'], p['y']) for p in base['points']])
        areas.append((len(pieces), poly))
        categories = {feature['category'] for feature in features}
        category = 'dense' if 'DENSE' in categories else 'light' if categories else None
        pieces.append({'kind': 'area', 'cat': category, 'poly': poly})
        for feature in features:
            points = [board_point(p['x'], p['y']) for p in feature['points']]
            poly = simplify(points)
            if len(poly) < 3:
                poly = points
            # The source supplies ground-level feature contours, rather than individual wall centre lines.
            pieces.append({'kind': 'feature', 'cat': feature['category'].lower(), 'poly': poly})
    if features_by_area or len(areas) != 16 or any(len(piece['poly']) < 3 for piece in pieces):
        raise ValueError(f'Incomplete terrain: {source["id"]}')
    return pieces, areas


def deployment_for(pattern, source, layout_id):
    zones = [
        {'player': {'opponent': 'attacker', 'player': 'defender'}[z['type']],
         'poly': [board_point(p['x'], p['y']) for p in z['points']]}
        for z in source['deploymentZones']
    ]
    samples = [(x + 0.5, y + 0.5) for x in range(60) for y in range(44)]
    source_masks = {z['player']: {p for p in samples if contains(z['poly'], p)} for z in zones}
    transforms = [
        lambda x, y: (x, y), lambda x, y: (60 - x, 44 - y),
        lambda x, y: (60 - x, y), lambda x, y: (x, 44 - y),
    ]
    def mismatch(transform):
        return sum(
            len(source_masks[z['player']] ^ {p for p in samples if contains(z['poly'], transform(*p))})
            for z in pattern['zones']
        )
    transform = min(transforms, key=mismatch)
    if mismatch(transform) > 20:
        raise ValueError(f'Deployment orientation did not match: {layout_id}')
    territories = [
        {'player': t['player'], 'poly': [round_point(*transform(*p)) for p in t['poly']]}
        for t in pattern['territories']
    ]
    return {**pattern, 'id': f'ec14-{layout_id}', 'zones': zones, 'territories': territories}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('terrain', type=Path)
    parser.add_argument('measurements', type=Path)
    parser.add_argument('--battlefield', type=Path, default=ROOT / 'backend/roster-data/battlefield.json')
    args = parser.parse_args()
    review = read_json(REVIEW_DIR / 'gw-event-companion-1.4-layout-review.json')
    source = review['rapidIngress']
    terrain = read_snapshot(args.terrain, 'ELEVEN_E_LAYOUTS', source['terrain']['sha256'])
    measurements = read_snapshot(args.measurements, 'ELEVEN_E_MEASUREMENTS', source['measurements']['sha256'])
    markers = read_json(REVIEW_DIR / 'gw-event-companion-1.4-objectives.json')
    terrain_by_id = {row['id']: row for row in terrain}
    objectives_by_id = {row['id']: row['markers'] for row in markers['layouts']}
    changed = {row['id']: row for row in review['entries'] if row['changed']}
    battlefield = read_json(args.battlefield)
    if len(changed) != 26 or set(changed) != set(objectives_by_id) or not set(changed) <= {l['id'] for l in battlefield['layouts']}:
        raise ValueError('Incomplete Event Companion layout set')
    deployments = {d['id']: d for d in battlefield['deployments'] if not d['id'].startswith('ec14-')}
    for layout in battlefield['layouts']:
        entry = changed.get(layout['id'])
        if not entry:
            continue
        key = entry['rapidIngress']['id']
        source_layout = terrain_by_id[key]
        pieces, areas = pieces_for(source_layout)
        deployment = deployment_for(deployments[entry['candidateDeployment']], source_layout, layout['id'])
        deployments[deployment['id']] = deployment
        objectives = [
            {'x': p[0], 'y': p[1], 'role': marker['role']}
            for marker in objectives_by_id[layout['id']] for p in [board_point(marker['x'], marker['y'])]
        ]
        guides = convert_guides(measurements[key]['dimLines'], areas)
        if not guides:
            raise ValueError(f'No edge measurements: {key}')
        layout.update(deployment=deployment['id'], pieces=pieces, guides=guides, objectives=objectives)
        layout['eventCompanion']['geometryPending'] = False
    battlefield['deployments'] = list(deployments.values())
    battlefield['source']['changes'] = (
        '40kdc-data 1.4.5: 19 исходных схем. Event Companion v1.4: 26 обновлённых схем, '
        'геометрия и размеры сверены с Rapid Ingress (https://rapidingress.com/40k-layout-reference).'
    )
    battlefield['source']['eventCompanion'] = {'version': review['official']['version'], 'reference': 'https://rapidingress.com/40k-layout-reference'}
    args.battlefield.write_text(json.dumps(battlefield, ensure_ascii=False, separators=(',', ':')))
    print(f'Event Companion v1.4: {len(changed)} updated maps')


if __name__ == '__main__':
    main()
