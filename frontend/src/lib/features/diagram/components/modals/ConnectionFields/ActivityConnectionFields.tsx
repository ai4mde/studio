import { FormControl, FormLabel, Input, Select, Option, Switch } from "@mui/joy";
import React, { useEffect } from "react";
import type { Node as RFNode } from "reactflow";

import { RelatedDiagram } from "$diagram/types/diagramState";

type Props = {
  object: any;
  sourceNode?: RFNode;
  classDiagrams?: RelatedDiagram[];
  setObject: (o: any) => void;
  hideGuard?: boolean;
};

export const ActivityConnectionFields: React.FC<Props> = ({
  object,
  sourceNode,
  classDiagrams,
  setObject,
  hideGuard,
}) => {
  useEffect(
    () =>
      setObject((o: any) => ({
        ...o,
        isDirected: o.isDirected ?? true,
        type: o.type ?? "controlflow",
        condition: o.condition ?? (sourceNode?.type === "decision" ? { isElse: true } : undefined),
      })),
    [],
  );

  const operators = [
    { name: "==", label: "==", supportedTypes: ["int", "string", "bool"] },
    { name: "!=", label: "!=", supportedTypes: ["int", "string", "bool"] },
    { name: "<", label: "<", supportedTypes: ["int"] },
    { name: "<=", label: "<=", supportedTypes: ["int"] },
    { name: ">", label: ">", supportedTypes: ["int"] },
    { name: ">=", label: ">=", supportedTypes: ["int"] },
  ]

  const aggregators = [
    { name: "sum", label: "SUM", supportedTypes: ["int"] },
    { name: "avg", label: "AVG", supportedTypes: ["int"] },
    { name: "min", label: "MIN", supportedTypes: ["int"] },
    { name: "max", label: "MAX", supportedTypes: ["int"] },
    { name: "count", label: "COUNT", supportedTypes: [] },
  ]


  const getOverlappingSupportedTypes = () => {
    const operator = operators.find((op) => op.name === object.condition?.operator);
    const aggregator = aggregators.find((agg) => agg.name === object.condition?.aggregator);

    if (!operator && !aggregator) {
      return [];
    }
    if (!aggregator) {
      return operator.supportedTypes;
    }
    // Find the intersection of supported types
    return (operator?.supportedTypes ?? []).filter((type) => aggregator.supportedTypes.includes(type),);

  }

  const classes = Array.from(new Map(
    classDiagrams?.flatMap((diagram) => diagram.nodes)
      .filter((node) => node.type === "class")
      .map((node) => [node.cls, node]),
  ).values());
  const selectedClass = object.condition?.target_class
    ? classes.find((node) => node.cls === object.condition.target_class)
    : classes.find((node) => node.classAttributes?.some(
        (attribute) => attribute.id === object.condition?.attributeId && !!attribute.id,
      ));

  const shouldHideGuard = hideGuard === true || sourceNode?.type === "decision" || !!object?.condition;

  return (
    <>
      {!shouldHideGuard && (
        <FormControl size="sm" className="w-full">
          <FormLabel>Guard</FormLabel>
          <Input
            value={object.guard ?? ""}
            onChange={(e) =>
              setObject((o: any) => ({
                ...o,
                guard: e.target.value,
                type: "controlflow",
              }))
            }
          />
        </FormControl>
      )}

      <FormControl size="sm" className="w-full">
        <FormLabel>Weight</FormLabel>
        <Input
          value={object.weight ?? ""}
          onChange={(e) =>
            setObject((o: any) => ({
              ...o,
              weight: e.target.value,
              type: "controlflow",
            }))
          }
        />
      </FormControl>

      {object.type == "controlflow" && sourceNode?.type == "decision" && (
        <>
          <FormControl size="sm" className="w-full">
            <FormLabel>Else Condition</FormLabel>
            <Switch
              checked={object.condition?.isElse}
              onChange={(e) =>
                setObject((o: any) => ({
                  ...o,
                  condition: e.target.checked
                    ? {
                      isElse: true,
                      target_class: "",
                      attributeId: null,
                      target_attribute: "",
                      target_attribute_type: "",
                      operator: "",
                      aggregator: "",
                      threshold: "",
                    }
                    : {
                      ...o.condition,
                      isElse: false,
                    }
                }))
              }
              sx={{ alignSelf: "flex-start" }}
            />
          </FormControl>

          {!object.condition?.isElse && (
            <>
              <FormControl size="sm" className="w-full">
                <FormLabel>Class</FormLabel>
                <Select
                  value={selectedClass?.cls ?? null}
                  onChange={(_, v) =>
                    setObject((o: any) => ({
                      ...o,
                      condition: {
                        ...o.condition,
                        target_class: v,
                        attributeId: null,
                        target_attribute: "",
                        target_attribute_type: "",
                      },
                    }))
                  }
                >
                  {classes.map((node) => (
                    <Option key={node.cls} value={node.cls}>
                      {node.name}
                    </Option>
                  ))}
                </Select>
              </FormControl>
              <FormControl size="sm" className="w-full">
                <FormLabel>Aggregate function</FormLabel>
                <Select
                  value={object.condition?.aggregator || ""}
                  onChange={(_, v) =>
                    setObject((o: any) => ({
                      ...o,
                      condition: {
                        ...o.condition,
                        aggregator: v,
                        attributeId: null,
                        target_attribute: "",
                        target_attribute_type: "",
                        threshold: "",
                      },
                    }))
                  }
                >
                  <Option value="">None</Option>
                  {aggregators
                    .map((op) => (
                      <Option key={op.name} value={op.name}>
                        {op.label}
                      </Option>
                    ))}
                </Select>
              </FormControl>
              <FormControl size="sm" className="w-full">
                <FormLabel>Operator</FormLabel>
                <Select
                  value={object.condition?.operator || ""}
                  onChange={(_, v) =>
                    setObject((o: any) => ({
                      ...o,
                      condition: {
                        ...o.condition,
                        operator: v,
                        attributeId: null,
                        target_attribute: "",
                        target_attribute_type: "",
                        threshold: "",
                      },
                    }))
                  }
                >
                  {operators
                    .map((op) => (
                      <Option key={op.name} value={op.name}>
                        {op.label}
                      </Option>
                    ))}
                </Select>
              </FormControl>
              {object.condition?.operator && object.condition?.aggregator != 'count' && (
                <FormControl size="sm" className="w-full">
                  <FormLabel>Target Attribute</FormLabel>
                  <Select
                    value={object.condition?.attributeId ?? null}
                    onChange={(_, id) => {
                      const selectedAttribute = selectedClass?.classAttributes?.find(
                        (attribute) => attribute.id === id,
                      );
                      setObject((o: any) => ({
                        ...o,
                        condition: {
                          ...o.condition,
                          target_class: selectedClass?.cls,
                          attributeId: selectedAttribute?.id ?? null,
                          target_attribute: selectedAttribute?.name ?? "",
                          target_attribute_type: selectedAttribute?.type ?? "",
                          threshold: "",
                        },
                      }));
                    }}
                  >
                    {selectedClass?.classAttributes
                      ?.filter((attribute) => attribute.id && getOverlappingSupportedTypes().includes(attribute.type))
                      .map((attribute) => (
                        <Option key={attribute.id} value={attribute.id}>
                          {attribute.name} ({attribute.type})
                        </Option>
                      ))}
                  </Select>
                </FormControl>
              )}
              {(object.condition?.target_attribute || (object.condition?.operator && object.condition?.aggregator === 'count')) && (
                <FormControl size="sm" className="w-full">
                  <FormLabel>Condition value</FormLabel>
                  {(object.condition?.target_attribute_type === "int" || object.condition?.aggregator === "count") && (
                    <Input
                      type="number"
                      value={object.condition?.threshold || ""}
                      onChange={(e) =>
                        setObject((o: any) => ({
                          ...o,
                          condition: {
                            ...o.condition,
                            threshold: e.target.value,
                          },
                        }))
                      }
                    />
                  )}
                  {object.condition?.target_attribute_type === "string" && (
                    <Input
                      type="text"
                      value={object.condition?.threshold || ""}
                      onChange={(e) =>
                        setObject((o: any) => ({
                          ...o,
                          condition: {
                            ...o.condition,
                            threshold: e.target.value,
                          },
                        }))
                      }
                    />
                  )}
                  {object.condition?.target_attribute_type === "bool" && (
                    <Select
                      value={object.condition?.threshold || ""}
                      onChange={(_, v) =>
                        setObject((o: any) => ({
                          ...o,
                          condition: {
                            ...o.condition,
                            threshold: v,
                          },
                        }))
                      }
                    >
                      <Option value="true">True</Option>
                      <Option value="false">False</Option>
                    </Select>
                  )}
                </FormControl>
              )}
            </>
          )}
        </>
      )}
    </>
  );
};

export default ActivityConnectionFields;
