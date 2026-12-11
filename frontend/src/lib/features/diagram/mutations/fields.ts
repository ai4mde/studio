// The frontend still uses the old (mostly camelCase) names for some classifier
// fields, the new backend uses snake_case. Map between them in one place so
// the components don't have to know about it.
const CLASSIFIER_FIELD_NAMES = {
    isAutomatic: "is_automatic",
    customCode: "custom_code",
};

const FRONTEND_TO_API = {
    ...CLASSIFIER_FIELD_NAMES,
    cls: "uml_class_id",
    signal: "signal_id",
};

const API_TO_FRONTEND = {
    ...Object.fromEntries(
        Object.entries(CLASSIFIER_FIELD_NAMES).map(([frontend, api]) => [api, frontend]),
    ),
    uml_class: "cls",
};

const renameKeys = (
    data: Record<string, any>,
    mapping: Record<string, string>,
) =>
    Object.fromEntries(
        Object.entries(data ?? {}).map(([key, value]) => [
            mapping[key] ?? key,
            value,
        ]),
    );

// Enum literals are plain strings in the editor, the backend wants
// { value, order } objects and sends them back that way
const literalsToApi = (literals: any[]) =>
    literals.map((literal, order) =>
        typeof literal === "string" ? { value: literal, order } : literal,
    );

const literalsFromApi = (literals: any[]) =>
    [...literals]
        .sort((a, b) => (a?.order ?? 0) - (b?.order ?? 0))
        .map((literal) => (typeof literal === "string" ? literal : literal?.value ?? ""));

export const classifierDataToApi = (data: Record<string, any>) => {
    const renamed = renameKeys(data, FRONTEND_TO_API);
    if (Array.isArray(renamed.literals)) {
        renamed.literals = literalsToApi(renamed.literals);
    }
    return renamed;
};

export const classifierDataFromApi = (data: Record<string, any>) => {
    const renamed = renameKeys(data, API_TO_FRONTEND);
    if (Array.isArray(renamed.literals)) {
        renamed.literals = literalsFromApi(renamed.literals);
    }
    return renamed;
};

// Classifier types that are spelled differently on the frontend
const TYPE_FRONTEND_TO_API: Record<string, string> = {
    system_boundary: "systemboundary",
};

const TYPE_API_TO_FRONTEND: Record<string, string> = Object.fromEntries(
    Object.entries(TYPE_FRONTEND_TO_API).map(([frontend, api]) => [api, frontend]),
);

export const classifierTypeToApi = (type: string) =>
    TYPE_FRONTEND_TO_API[type] ?? type;

export const classifierTypeFromApi = (type: string) =>
    TYPE_API_TO_FRONTEND[type] ?? type;

export const controlFlowToApi = (data: Record<string, any>) => {
    const { condition, weight, guard } = data;
    return {
        guard: guard ?? "",
        weight: weight === "" ? null : weight ?? null,
        ...(condition && {
            is_else: !!condition.isElse,
            attribute_id: condition.isElse ? null : condition.attributeId ?? null,
            target_class_id: !condition.isElse && condition.aggregator === "count"
                ? condition.target_class || null
                : null,
            operator: condition.isElse ? "" : condition.operator ?? "",
            aggregator: condition.isElse ? "" : condition.aggregator ?? "",
            comparison_value: condition.isElse ? "" : String(condition.threshold ?? ""),
        }),
    };
};

export const controlFlowFromApi = (data: Record<string, any>) => ({
    ...data,
    condition: data.is_else || data.operator ? {
        isElse: data.is_else,
        attributeId: data.attribute?.id,
        target_class: data.target_class_id,
        target_class_name: data.target_class_name,
        target_attribute: data.attribute?.name,
        target_attribute_type: data.attribute?.type,
        operator: data.operator,
        aggregator: data.aggregator,
        threshold: data.comparison_value,
    } : undefined,
});

// Multiplicity is shown as "1", "0..1", "*" or "1..*" in the UI,
// the backend stores a lower and an upper bound (null means *)
const MULTIPLICITY_BOUNDS: Record<string, [number, number | null]> = {
    "1": [1, 1],
    "0..1": [0, 1],
    "*": [0, null],
    "1..*": [1, null],
};

const boundsToText = (lower: number, upper: number | null) =>
    Object.entries(MULTIPLICITY_BOUNDS).find(
        ([, [l, u]]) => l === lower && u === upper,
    )?.[0] ?? `${lower}..${upper ?? "*"}`;

export const multiplicityToApi = (multiplicity?: { source?: string; target?: string }) => {
    const [source_lower, source_upper] = MULTIPLICITY_BOUNDS[multiplicity?.source ?? "1"] ?? [1, 1];
    const [target_lower, target_upper] = MULTIPLICITY_BOUNDS[multiplicity?.target ?? "1"] ?? [1, 1];
    return { source_lower, source_upper, target_lower, target_upper };
};

export const multiplicityFromApi = (multiplicity?: any) =>
    multiplicity
        ? {
              source: boundsToText(multiplicity.source_lower, multiplicity.source_upper),
              target: boundsToText(multiplicity.target_lower, multiplicity.target_upper),
          }
        : undefined;
