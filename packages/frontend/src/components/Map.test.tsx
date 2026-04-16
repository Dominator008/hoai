import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';

const mockSetTransform = vi.fn();
const mockSeaGeographies = [
  { rsmKey: 'sea-1', type: 'Feature', properties: { NAME: 'North Sea', provinceId: 'sea-north-sea', area: 10 }, geometry: { type: 'Polygon', coordinates: [] } },
  { rsmKey: 'sea-2', type: 'Feature', properties: { NAME: 'Gulf of Mexico', provinceId: 'sea-gulf-of-mexico', area: 10 }, geometry: { type: 'Polygon', coordinates: [] } },
];
const mockLandGeographies = [
  { rsmKey: 'land-1', type: 'Feature', properties: { iso_3166_2: 'US-NY', name: 'Test Province', adm0_a3: 'USA' }, geometry: { type: 'Polygon', coordinates: [] } },
];

vi.mock('react-zoom-pan-pinch', () => ({
  TransformWrapper: ({ children, onTransform }: any) => {
    (globalThis as any).lastOnTransform = onTransform;
    return <div>{children}</div>;
  },
  TransformComponent: ({ children }: any) => <div>{children}</div>,
}));

vi.mock('react-simple-maps', () => ({
  ComposableMap: ({ children }: any) => <svg data-testid="mock-map">{children}</svg>,
  Geographies: ({ geography, children }: any) => (
    <g>{children({ geographies: geography?.features ?? [] })}</g>
  ),
  Geography: ({ geography, onClick, fill, stroke }: any) => (
    <path
      data-testid={`geo-${geography.properties.provinceId ?? geography.properties.iso_3166_2.toLowerCase()}`}
      data-stroke={stroke}
      data-fill={fill}
      onClick={onClick}
    />
  ),
}));

vi.mock('d3-geo', () => ({
  geoMercator: () => {
    const projection = ((coords: [number, number]) => [coords[0] + 400, coords[1] + 200]) as any;
    projection.scale = () => projection;
    projection.translate = () => projection;
    projection.center = () => projection;
    projection.clipExtent = () => projection;
    projection.invert = (coords: [number, number]) => [coords[0] - 400, coords[1] - 200];
    return projection;
  },
  geoContains: (feature: any, lonLat: [number, number]) => {
    if (Math.abs(lonLat[0] - 15) > 20 || Math.abs(lonLat[1] - 10) > 20) return false;
    return ['sea-north-sea', 'sea-gulf-of-mexico'].includes(feature?.properties?.provinceId);
  },
  geoArea: (feature: any) => (feature?.properties?.provinceId === 'sea-north-sea' ? 0.04 : 0.08),
}));

import MapComponent, { normalizeSeaFeatureGeometry } from './Map';

describe('MapComponent Tactical Features V12', () => {
  const baseProvinces: Record<string, any> = {
    "us-ny": { id: "us-ny", name: 'Test Province', type: "LAND", owner: "USA", x: 0, y: 0, neighborCount: 3 },
    "sea-north-sea": { id: "sea-north-sea", name: 'North Sea', type: "SEA", owner: null, x: 15, y: 10, neighborCount: 5 },
    "sea-gulf-of-mexico": { id: "sea-gulf-of-mexico", name: 'Gulf of Mexico', type: "SEA", owner: null, x: -89, y: 24, neighborCount: 5 },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.fetch = vi.fn(async (input: string) => ({
      json: async () => input === '/sea.json'
        ? { type: 'FeatureCollection', features: mockSeaGeographies }
        : { type: 'FeatureCollection', features: mockLandGeographies },
    })) as any;
  });

  it('shows a loading overlay before map data is ready', async () => {
    render(
      <MapComponent
        provinces={baseProvinces}
        countries={[]}
        battles={{}}
        selectedProvinceId={null}
        onProvinceSelect={() => {}}
        selectedUnitId={null}
        onUnitSelect={() => {}}
        selectedBattleId={null}
        onBattleSelect={() => {}}
      />
    );

    expect(screen.getByText('Loading Theater Map')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Loading Theater Map')).not.toBeInTheDocument());
  });

  it('renders units in world coordinates once in the nearest visible world-copy', async () => {
    render(
      <MapComponent
        provinces={baseProvinces}
        countries={[{ name: 'USA', units: [{ id: 101, type: 'TANK', location: "us-ny", progress: 0, target: null, status: 'idle' }] }]}
        battles={{}}
        selectedProvinceId={null}
        onProvinceSelect={() => {}}
        selectedUnitId={null}
        onUnitSelect={() => {}}
        selectedBattleId={null}
        onBattleSelect={() => {}}
      />
    );

    await waitFor(() => expect(screen.queryByText('Loading Theater Map')).not.toBeInTheDocument());
    const unitIcons = screen.getAllByTestId('unit-icon');
    expect(unitIcons.length).toBe(1);
    expect(unitIcons[0].style.top).toBe('200px');
  });

  it('counter-scales units via --inv-scale so they stay fixed size at any zoom', async () => {
    const { container } = render(
      <MapComponent
        provinces={baseProvinces}
        countries={[{ name: 'USA', units: [{ id: 101, type: 'TANK', location: "us-ny", progress: 0, target: null, status: 'idle' }] }]}
        battles={{}}
        selectedProvinceId={null}
        onProvinceSelect={() => {}}
        selectedUnitId={null}
        onUnitSelect={() => {}}
        selectedBattleId={null}
        onBattleSelect={() => {}}
      />
    );

    await waitFor(() => expect(screen.queryByText('Loading Theater Map')).not.toBeInTheDocument());
    const onTransform = (globalThis as any).lastOnTransform;
    const root = container.querySelector('[data-testid="map-container"]') as HTMLElement;

    act(() => {
      onTransform({
        state: { scale: 4, positionX: -1600, positionY: -800 },
        setTransform: mockSetTransform,
      });
    });
    expect(root.style.getPropertyValue('--inv-scale')).toBe('0.25');
  });

  it('uses the clicked sea feature province id', async () => {
    const onProvinceSelect = vi.fn();

    render(
      <MapComponent
        provinces={baseProvinces}
        countries={[]}
        battles={{}}
        selectedProvinceId={null}
        onProvinceSelect={onProvinceSelect}
        selectedUnitId={null}
        onUnitSelect={() => {}}
        selectedBattleId={null}
        onBattleSelect={() => {}}
      />
    );

    await waitFor(() => expect(screen.queryByText('Loading Theater Map')).not.toBeInTheDocument());
    fireEvent.click(screen.getAllByTestId('geo-sea-gulf-of-mexico')[0], { clientX: 830, clientY: 420 });
    expect(onProvinceSelect).toHaveBeenCalledWith('sea-gulf-of-mexico');
  });

  it('replaces the malformed Korea Strait polygon with a bounded local geometry', () => {
    const normalized = normalizeSeaFeatureGeometry({
      type: 'Feature',
      properties: { NAME: 'Korea Strait', provinceId: 'sea-korea-strait' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [129.56183882051485, 35.94739268650058],
          [129.48561608288426, 35.68758942315314],
          [129.49279910697285, 35.71213572849176],
          [129.56183882051485, 35.94739268650058],
        ]],
      },
    } as any);

    expect(normalized.geometry).toEqual({
      type: 'Polygon',
      coordinates: [[
        [128.55, 33.35],
        [128.55, 35.55],
        [130.75, 35.55],
        [130.75, 33.35],
        [128.55, 33.35],
      ]],
    });
  });

  it('highlights only the selected sea zone', async () => {
    render(
      <MapComponent
        provinces={baseProvinces}
        countries={[]}
        battles={{}}
        selectedProvinceId="sea-gulf-of-mexico"
        onProvinceSelect={() => {}}
        selectedUnitId={null}
        onUnitSelect={() => {}}
        selectedBattleId={null}
        onBattleSelect={() => {}}
      />
    );

    await waitFor(() => expect(screen.queryByText('Loading Theater Map')).not.toBeInTheDocument());
    screen.getAllByTestId('geo-sea-gulf-of-mexico').forEach((node) => {
      expect(node).toHaveAttribute('data-stroke', '#e2e8f0');
    });
    screen.getAllByTestId('geo-sea-north-sea').forEach((node) => {
      expect(node).toHaveAttribute('data-stroke', '#1e3a5f');
    });
  });

  it('fans out engaged units from multiple countries in the same province', async () => {
    render(
      <MapComponent
        provinces={baseProvinces}
        countries={[
          { name: 'USA', units: [{ id: 101, type: 'TANK', location: "sea-north-sea", progress: 0, target: null, status: 'engaged', battleId: 'us-ny' }] },
          { name: 'Germany', units: [{ id: 202, type: 'INF', location: "sea-north-sea", progress: 0, target: null, status: 'engaged', battleId: 'us-ny' }] },
        ]}
        battles={{
          "us-ny": {
            attacker: 'Germany',
            defender: 'USA',
            strengthAttacker: 80,
            strengthDefender: 70,
            attackerCount: 1,
            defenderCount: 1,
            attackers: [202],
            defenders: [101],
          },
        }}
        selectedProvinceId={null}
        onProvinceSelect={() => {}}
        selectedUnitId={null}
        onUnitSelect={() => {}}
        selectedBattleId={null}
        onBattleSelect={() => {}}
      />
    );

    await waitFor(() => expect(screen.queryByText('Loading Theater Map')).not.toBeInTheDocument());
    const unitIcons = screen.getAllByTestId('unit-icon');
    const germanyIcon = unitIcons.find((icon) => icon.getAttribute('data-country') === 'Germany');
    const usaIcon = unitIcons.find((icon) => icon.getAttribute('data-country') === 'USA');
    const uniqueTops = new Set(unitIcons.map((icon) => icon.style.top));

    expect(germanyIcon).toBeTruthy();
    expect(usaIcon).toBeTruthy();
    expect(germanyIcon!.style.marginLeft).not.toBe(usaIcon!.style.marginLeft);
    expect(germanyIcon!.style.marginLeft).toContain('-18px');
    expect(usaIcon!.style.marginLeft).toContain('18px');
    expect(uniqueTops.size).toBe(1);
    expect([...uniqueTops][0]).toBe('200px');
  });

  it('lets engaged units stay selectable during combat', async () => {
    const onUnitSelect = vi.fn();
    const onBattleSelect = vi.fn();

    render(
      <MapComponent
        provinces={baseProvinces}
        countries={[
          { name: 'Germany', units: [{ id: 202, type: 'INF', location: "sea-north-sea", progress: 0, target: null, status: 'engaged', battleId: 'us-ny' }] },
        ]}
        battles={{
          "us-ny": {
            attacker: 'Germany',
            defender: 'USA',
            strengthAttacker: 80,
            strengthDefender: 70,
            attackerCount: 1,
            defenderCount: 1,
            attackers: [202],
            defenders: [],
          },
        }}
        selectedProvinceId={null}
        onProvinceSelect={() => {}}
        selectedUnitId={null}
        onUnitSelect={onUnitSelect}
        selectedBattleId={null}
        onBattleSelect={onBattleSelect}
      />
    );

    await waitFor(() => expect(screen.queryByText('Loading Theater Map')).not.toBeInTheDocument());
    fireEvent.click(screen.getByTestId('unit-icon'));
    expect(onUnitSelect).toHaveBeenCalledWith(202);
    expect(onBattleSelect).not.toHaveBeenCalled();
  });
});
