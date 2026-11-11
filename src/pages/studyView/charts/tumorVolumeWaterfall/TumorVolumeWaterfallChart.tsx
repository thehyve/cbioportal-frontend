import * as React from 'react';
import { useMemo, useState } from 'react';
import { observer } from 'mobx-react';
import { TumorVolumeMeasurement } from 'cbioportal-ts-api-client';
import { StudyViewPageStore } from 'pages/studyView/StudyViewPageStore';
import {
    COLORS,
    getTumorVolumePatientKey,
} from 'pages/studyView/StudyViewUtils';
import { getPatientViewUrl } from 'shared/api/urls';
import {
    CLI_FEMALE_COLOR,
    CLI_MALE_COLOR,
    DEFAULT_NA_COLOR,
} from 'shared/lib/Colors';
import { STUDY_VIEW_CONFIG } from 'pages/studyView/StudyViewConfig';

interface TumorMeasurement {
    patientKey: string;
    studyId: string;
    patientId: string;
    day: number;
    value: number;
}

interface WaterfallDatum {
    patientKey: string;
    studyId: string;
    patientId: string;
    day: number;
    value: number;
}

export interface ITumorVolumeWaterfallChartProps {
    store: StudyViewPageStore;
    width: number;
    height: number;
}

const BEST_RESPONSE = 'best';
// A measurement belongs to a compare point if its day is within this fraction of it.
const DAY_TOLERANCE = 0.1;
const SELECT_HEIGHT = 32;
// Day options need at least this many patients; only the best-covered days are kept.
const MIN_PATIENTS_PER_OPTION = 10;
const MAX_DAY_OPTIONS = 20;
const MARGIN = { top: 10, right: 10, left: 45 };
const LEGEND_ROW_HEIGHT = 14;
// Reference lines for progressive disease (+20%) and partial response (-30%).
const THRESHOLDS = [20, -30];
const UNKNOWN = 'Unknown';

type ColorBy = 'change' | 'sex' | 'cancerType';
type SexCategory = 'Female' | 'Male' | 'Unknown';

const CHANGE_COLORS = {
    Increase: STUDY_VIEW_CONFIG.colors.theme.primary,
    Decrease: STUDY_VIEW_CONFIG.colors.theme.secondary,
};
const SEX_COLORS: { [category in SexCategory]: string } = {
    Female: CLI_FEMALE_COLOR,
    Male: CLI_MALE_COLOR,
    Unknown: DEFAULT_NA_COLOR,
};

export function getSexCategory(value: string | undefined): SexCategory {
    switch ((value || '').trim().toUpperCase()) {
        case 'F':
        case 'FEMALE':
            return 'Female';
        case 'M':
        case 'MALE':
            return 'Male';
        default:
            return 'Unknown';
    }
}

export function parseTumorMeasurements(
    measurements: TumorVolumeMeasurement[]
): TumorMeasurement[] {
    return measurements.map(m => ({
        patientKey: getTumorVolumePatientKey(m.studyId, m.patientId),
        studyId: m.studyId,
        patientId: m.patientId,
        day: m.day,
        value: m.percentageChange,
    }));
}

export function getComparePoints(measurements: TumorMeasurement[]): number[] {
    const countByDay = new Map<number, number>();
    measurements.forEach(m => {
        if (m.day > 0) countByDay.set(m.day, (countByDay.get(m.day) || 0) + 1);
    });
    const days = Array.from(countByDay.keys()).sort((a, b) => a - b);
    const coverage = (point: number) =>
        days
            .filter(d => Math.abs(d - point) <= point * DAY_TOLERANCE)
            .reduce((sum, d) => sum + countByDay.get(d)!, 0);

    // Compare points are real measurement days. Starting at the earliest uncovered day,
    // take the day with the widest coverage whose window still includes that day.
    const points: number[] = [];
    let i = 0;
    while (i < days.length) {
        const first = days[i];
        let best = first;
        let bestCoverage = coverage(first);
        days.forEach(candidate => {
            if (candidate > first && candidate * (1 - DAY_TOLERANCE) <= first) {
                const c = coverage(candidate);
                if (c > bestCoverage) {
                    best = candidate;
                    bestCoverage = c;
                }
            }
        });
        points.push(best);
        while (i < days.length && days[i] <= best * (1 + DAY_TOLERANCE)) {
            i++;
        }
    }
    return points;
}

export function buildWaterfallData(
    measurements: TumorMeasurement[],
    selectedDay: string
): WaterfallDatum[] {
    const perPatient = new Map<string, TumorMeasurement>();
    const target = Number(selectedDay);

    measurements.forEach(m => {
        if (selectedDay === BEST_RESPONSE) {
            // Day 0 is the baseline, not a response.
            if (m.day <= 0) return;
            const previous = perPatient.get(m.patientKey);
            if (!previous || m.value < previous.value) {
                perPatient.set(m.patientKey, m);
            }
        } else if (Math.abs(m.day - target) <= target * DAY_TOLERANCE) {
            // Keep the measurement closest to the compare point.
            const previous = perPatient.get(m.patientKey);
            if (
                !previous ||
                Math.abs(m.day - target) < Math.abs(previous.day - target)
            ) {
                perPatient.set(m.patientKey, m);
            }
        }
    });

    return Array.from(perPatient.values())
        .map(({ patientKey, studyId, patientId, day, value }) => ({
            patientKey,
            studyId,
            patientId,
            day,
            value,
        }))
        .sort((a, b) => a.value - b.value);
}

const TumorVolumeWaterfallChart: React.FunctionComponent<ITumorVolumeWaterfallChartProps> = observer(
    ({ store, width, height }) => {
        const [selectedDay, setSelectedDay] = useState<string>(BEST_RESPONSE);
        const [colorBy, setColorBy] = useState<ColorBy>('change');

        const backendMeasurements = store.tumorVolumeMeasurements.result;
        const selectedPatients = store.selectedPatients;
        const patientAttributes = store.tumorVolumePatientAttributes.result;

        const measurements = useMemo(() => {
            const selected = new Set(
                selectedPatients.map(p =>
                    getTumorVolumePatientKey(p.studyId, p.patientId)
                )
            );
            return parseTumorMeasurements(
                backendMeasurements.filter(m =>
                    selected.has(getTumorVolumePatientKey(m.studyId, m.patientId))
                )
            );
        }, [backendMeasurements, selectedPatients]);

        const comparePoints = useMemo(() => getComparePoints(measurements), [
            measurements,
        ]);

        const patientCounts = useMemo(() => {
            const counts = new Map<string, number>();
            [BEST_RESPONSE, ...comparePoints.map(String)].forEach(day =>
                counts.set(day, buildWaterfallData(measurements, day).length)
            );
            return counts;
        }, [measurements, comparePoints]);

        const dayOptions = useMemo(() => {
            const count = (day: number) => patientCounts.get(String(day)) || 0;
            return comparePoints
                .filter(day => count(day) >= MIN_PATIENTS_PER_OPTION)
                .sort((a, b) => count(b) - count(a) || a - b)
                .slice(0, MAX_DAY_OPTIONS)
                .sort((a, b) => a - b);
        }, [comparePoints, patientCounts]);

        // Fall back to best response if the chosen day dropped out of the options.
        const activeDay =
            selectedDay === BEST_RESPONSE ||
            dayOptions.includes(Number(selectedDay))
                ? selectedDay
                : BEST_RESPONSE;

        // Increases on the left, decreases on the right.
        const data = useMemo(
            () => buildWaterfallData(measurements, activeDay).reverse(),
            [measurements, activeDay]
        );

        // Reuse the colors of the Cancer Type chart so both charts agree;
        // fall back to the standard palette if that chart's data isn't available.
        const cancerTypeChartMeta = store.chartMetaSet['CANCER_TYPE'];
        const cancerTypeChartColors: { [type: string]: string } = {};
        if (colorBy === 'cancerType' && cancerTypeChartMeta) {
            store
                .getClinicalDataCount(cancerTypeChartMeta)
                .result?.forEach(item => {
                    cancerTypeChartColors[item.value] = item.color;
                });
        }
        // Palette fallback; built from all patients so colors don't shift when the selection changes.
        const cancerTypeColors = useMemo(() => {
            const types = Array.from(
                new Set(
                    backendMeasurements
                        .map(m =>
                            patientAttributes[
                                getTumorVolumePatientKey(m.studyId, m.patientId)
                            ]?.CANCER_TYPE?.trim()
                        )
                        .filter((t): t is string => !!t)
                )
            ).sort();
            const colors: { [type: string]: string } = {};
            types.forEach((type, i) => {
                colors[type] = COLORS[i % COLORS.length];
            });
            return colors;
        }, [backendMeasurements, patientAttributes]);

        const categoryOf = (item: WaterfallDatum): string => {
            const attributes = patientAttributes[item.patientKey];
            if (colorBy === 'sex') {
                return getSexCategory(attributes?.SEX);
            }
            if (colorBy === 'cancerType') {
                return attributes?.CANCER_TYPE?.trim() || UNKNOWN;
            }
            return item.value < 0 ? 'Decrease' : 'Increase';
        };

        const colorOf = (category: string): string => {
            if (category === UNKNOWN) return DEFAULT_NA_COLOR;
            if (colorBy === 'sex') return SEX_COLORS[category as SexCategory];
            if (colorBy === 'cancerType') {
                return (
                    cancerTypeChartColors[category] ||
                    cancerTypeColors[category] ||
                    DEFAULT_NA_COLOR
                );
            }
            return CHANGE_COLORS[category as keyof typeof CHANGE_COLORS];
        };

        const legendCategories =
            colorBy === 'change'
                ? Object.keys(CHANGE_COLORS)
                : Array.from(new Set(data.map(categoryOf))).sort((a, b) =>
                      a === UNKNOWN ? 1 : b === UNKNOWN ? -1 : a.localeCompare(b)
                  );

        // Legend items wrap onto further rows when they don't fit the plot width.
        const legendItemWidth = (label: string) => 26 + label.length * 6;
        let legendRowX = 0;
        let legendRow = 0;
        const legendLayout = legendCategories.map(label => {
            const itemWidth = legendItemWidth(label);
            if (
                legendRowX > 0 &&
                legendRowX + itemWidth > width - MARGIN.left - MARGIN.right
            ) {
                legendRow++;
                legendRowX = 0;
            }
            const placed = { label, x: legendRowX, row: legendRow };
            legendRowX += itemWidth;
            return placed;
        });
        const topMargin =
            MARGIN.top + (legendLayout.length ? legendRow + 1 : 0) * LEGEND_ROW_HEIGHT;

        const svgHeight = Math.max(0, height - SELECT_HEIGHT);
        const plotWidth = width - MARGIN.left - MARGIN.right;
        const barStep = data.length ? plotWidth / data.length : 0;
        const barWidth = Math.max(1, barStep - 2);
        const bottomMargin = 15;
        const plotHeight = svgHeight - topMargin - bottomMargin;

        const minValue = Math.min(0, ...THRESHOLDS, ...data.map(d => d.value));
        const maxValue = Math.max(0, ...THRESHOLDS, ...data.map(d => d.value));
        const range = maxValue - minValue || 1;
        const y = (value: number) =>
            topMargin + ((maxValue - value) / range) * plotHeight;
        const zeroY = y(0);

        // Highest priority first; skip labels that would overlap an earlier one.
        const yTicks = [0, ...THRESHOLDS, maxValue, minValue].reduce(
            (kept, tick) =>
                kept.some(k => Math.abs(y(k) - y(tick)) < 11)
                    ? kept
                    : [...kept, tick],
            [] as number[]
        );

        return (
            <div style={{ width, height }}>
                <div style={{ height: SELECT_HEIGHT, padding: '4px 8px' }}>
                    <select
                        aria-label="Tumor volume measurement"
                        value={activeDay}
                        onChange={e => setSelectedDay(e.target.value)}
                    >
                        <option value={BEST_RESPONSE}>
                            Best Response ({patientCounts.get(BEST_RESPONSE)}{' '}
                            patients)
                        </option>
                        {dayOptions.map(day => (
                            <option key={day} value={String(day)}>
                                Day {day} (±{DAY_TOLERANCE * 100}%) (
                                {patientCounts.get(String(day))} patients)
                            </option>
                        ))}
                    </select>
                    <select
                        aria-label="Color bars by"
                        style={{ marginLeft: 10 }}
                        value={colorBy}
                        onChange={e => setColorBy(e.target.value as ColorBy)}
                    >
                        <option value="change">Color: increase/decrease</option>
                        <option value="sex">Color: sex</option>
                        <option value="cancerType">Color: cancer type</option>
                    </select>
                    <span style={{ marginLeft: 10, color: '#666' }}>
                        {data.length} patients
                    </span>
                </div>

                {data.length === 0 ? (
                    <div style={{ padding: 8 }}>
                        No tumor measurements for this selection.
                    </div>
                ) : (
                    <svg width={width} height={svgHeight}>
                        <line
                            x1={MARGIN.left}
                            x2={width - MARGIN.right}
                            y1={zeroY}
                            y2={zeroY}
                            stroke="#555"
                            strokeWidth={1.5}
                        />

                        {THRESHOLDS.map(threshold => (
                            <line
                                key={threshold}
                                x1={MARGIN.left}
                                x2={width - MARGIN.right}
                                y1={y(threshold)}
                                y2={y(threshold)}
                                stroke="#555"
                                strokeWidth={1}
                                strokeDasharray="2 3"
                            />
                        ))}

                        {data.map((item, index) => {
                            const x = MARGIN.left + index * barStep;
                            const valueY = y(item.value);
                            return (
                                <g
                                    key={item.patientKey}
                                    style={{ cursor: 'pointer' }}
                                    onClick={() =>
                                        window.open(
                                            getPatientViewUrl(
                                                item.studyId,
                                                item.patientId
                                            ),
                                            '_blank'
                                        )
                                    }
                                >
                                    <title>
                                        {`${
                                            item.patientId
                                        }: ${item.value.toFixed(1)}% (day ${
                                            item.day
                                        })${
                                            colorBy !== 'change'
                                                ? `, ${categoryOf(item)}`
                                                : ''
                                        }`}
                                    </title>
                                    {/* Transparent full-height hit area so short bars are easy to click */}
                                    <rect
                                        x={x}
                                        y={topMargin}
                                        width={barStep}
                                        height={plotHeight}
                                        fill="transparent"
                                    />
                                    <rect
                                        x={x}
                                        y={Math.min(valueY, zeroY)}
                                        width={barWidth}
                                        height={Math.max(
                                            1,
                                            Math.abs(zeroY - valueY)
                                        )}
                                        fill={colorOf(categoryOf(item))}
                                    />
                                </g>
                            );
                        })}

                        {yTicks.map(tick => (
                            <text
                                key={tick}
                                x={MARGIN.left - 4}
                                y={y(tick) + 3}
                                fontSize={10}
                                textAnchor="end"
                            >
                                {tick.toFixed(0)}%
                            </text>
                        ))}
                        <text
                            x={10}
                            y={topMargin + plotHeight / 2}
                            fontSize={10}
                            textAnchor="middle"
                            transform={`rotate(-90 10 ${topMargin +
                                plotHeight / 2})`}
                        >
                            Change from baseline (%)
                        </text>

                        <g transform={`translate(${MARGIN.left}, 4)`}>
                            {legendLayout.map(item => (
                                <g
                                    key={item.label}
                                    transform={`translate(${item.x}, ${item.row *
                                        LEGEND_ROW_HEIGHT})`}
                                >
                                    <rect
                                        width={10}
                                        height={10}
                                        fill={colorOf(item.label)}
                                    />
                                    <text x={14} y={9} fontSize={10}>
                                        {item.label}
                                    </text>
                                </g>
                            ))}
                        </g>
                    </svg>
                )}
            </div>
        );
    }
);

export default TumorVolumeWaterfallChart;
