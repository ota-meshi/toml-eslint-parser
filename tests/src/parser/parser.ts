import assert from "node:assert";
import fs from "node:fs";

import { KEYS } from "../../../src/visitor-keys.ts";
import { traverseNodes, getKeys } from "../../../src/traverse.ts";
import { getStaticTOMLValue } from "../../../src/utils.ts";
import type { TOMLProgram } from "../../../src/ast/index.ts";
import { ParseError, parseTOML } from "../../../src/index.ts";
import * as IarnaTOML from "@iarna/toml";
import { listUpFixtures, stringify } from "./utils.ts";
import type { TOMLVersionOption } from "../../../src/parser-options.ts";

function parse(code: string, filePath: string, v: TOMLVersionOption) {
  return parseTOML(code, { filePath, tomlVersion: v });
}

describe("Check for AST.", () => {
  for (const {
    filename,
    inputFileName,
    specAssertion,
    v1,
    "v1.1": v1P1,
  } of listUpFixtures()) {
    describe(filename, () => {
      const input = fs.readFileSync(inputFileName, "utf8");
      for (const v of [
        { ...v1, v: "1.0" as const },
        { ...v1P1, v: "1.1" as const },
      ]) {
        describe(`v${v.v}`, () => {
          const output = fs.readFileSync(v.outputFileName, "utf8");

          let ast: any;
          it("most to generate the expected AST.", () => {
            try {
              ast = parse(input, inputFileName, v.v);

              if (v.invalid && !input.includes("\ufffd")) {
                assert.fail("Expected error");
              }
            } catch (e: any) {
              if (v.valid) {
                if (e instanceof ParseError) {
                  e.message = `${e.message}@line:${e.lineNumber},column:${e.column}`;
                }
                throw e;
              }
              if (
                typeof e.lineNumber === "number" &&
                typeof e.column === "number"
              ) {
                assert.strictEqual(
                  stringify(
                    `${e.message}@line:${e.lineNumber},column:${e.column}`,
                  ),
                  output,
                );
                return;
              }
              throw e;
            }
            const astJson = stringify(ast, true);
            assert.strictEqual(astJson, output);
          });

          it("location must be correct.", () => {
            if (!ast) return;

            // check tokens
            checkTokens(ast, input);

            // check keys
            traverseNodes(ast, {
              enterNode(node) {
                const allKeys = KEYS[node.type];
                for (const key of getKeys(node, {})) {
                  assert.ok(allKeys.includes(key), `missing '${key}' key`);
                }
              },
              leaveNode() {
                // noop
              },
            });

            checkLoc(ast, inputFileName, input);
          });

          it("return value of getStaticTOMLValue must be correct.", () => {
            if (!ast) return;
            // check getStaticTOMLValue
            const value = fs.readFileSync(v.valueFileName, "utf8");
            assert.strictEqual(stringify(getStaticTOMLValue(ast)), value);
          });

          if (specAssertion && ast) {
            it("return value of getStaticTOMLValue must pass the assertion.", () => {
              specAssertion(getStaticTOMLValue(ast));
            });
          }
          it("Compare with IarnaTOML results.", () => {
            if (!ast || v.v !== "1.0") return;

            if (
              [
                // There are DateTime-related differences.
                "datetime01-input.toml",
                "local-date-sample01-input.toml",
                "local-date-time-sample01-input.toml",
                "table-sample11-top-level-table-input.toml",
                "date01-leading-zero-input.toml",
                "date-time03-min-input.toml",
                "leap-year01-input.toml",
                "leap-year02-input.toml",
                "spec-time-1.toml",
                "spec-time-2.toml",
                "spec-date-local-1.toml",
                "spec-date-time-local-1.toml",
                "spec-date-time-local-2.toml",
                "spec/table-7.toml",
                "spec/local-date-time-0.toml",
                "spec/local-date-0.toml",
                "datetime/local.toml",
                "datetime/local-date.toml",
                "datetime/leap-year.toml",
                "datetime/edge.toml",
                "comment/everywhere.toml",
                "spec-1.0.0/local-date-0.toml",
                "spec-1.0.0/local-date-time-0.toml",
                "spec-1.0.0/table-7.toml",
                "spec-1.1.0/common-30.toml",
                "spec-1.1.0/common-32.toml",
                "spec-1.1.0/common-44.toml",
                // -0
                // "spec-float-9.toml",
                // big int
                "spec-int-max.toml",
                "spec-int-min.toml",
                "integer/long.toml",
                // newline
                "control/rawmulti-cd.toml",
                "control/multi-cr.toml",
                "control/rawmulti-cr.toml",
                // cannot parse
                "local-time-sample01-input.toml",
                "sample08-dates-and-times-input.toml",
                "number-exponent01-with-sign-input.toml",
                "time01-input.toml",
                "date-time02-fraction-input.toml",
                "leap-second01-input.toml",
                "string/multiline-escaped-crlf.toml",
                "spec/local-time-0.toml",
                "float/zero.toml",
                "datetime/local-time.toml",
                "datetime/datetime.toml",
                "control/bare-cr.toml",
                "array/array.toml",
                "spec-1.0.0/local-time-0.toml",
                "spec-1.1.0/common-33.toml",
              ].includes(filename)
            ) {
              // There are known differences.
              return;
            }
            assert.deepStrictEqual(
              getStaticTOMLValue(ast),
              IarnaTOML.parse(input),
            );
          });

          it("even if Win, it must be correct.", () => {
            if (!ast) return;
            const inputForWin = input.replace(/\n/g, "\r\n");
            // check
            const astForWin = parse(inputForWin, inputFileName, v.v);
            // check tokens
            checkTokens(astForWin, inputForWin);
          });
        });
      }
    });
  }
});

describe("Long strings", () => {
  for (const delimiter of ['"', "'", '"""', "'''"]) {
    it(`parses a long string delimited by ${delimiter}`, () => {
      const value = "a\u{1F600}b".repeat(50_000);
      const input = `key = ${delimiter}${value}${delimiter}`;
      const ast = parseTOML(input);
      assert.strictEqual(getStaticTOMLValue(ast).key, value);
      checkTokens(ast, input);
    });
  }
});

function checkTokens(ast: TOMLProgram, input: string) {
  const allTokens = [...ast.tokens, ...ast.comments].sort(
    (a, b) => a.range[0] - b.range[0],
  );

  assert.strictEqual(
    input.replace(/\s/gu, ""),
    allTokens
      .map((t) => (t.type === "Block" ? `#${t.value}` : t.value))
      .join("")
      .replace(/\s/gu, ""),
  );

  // check loc
  for (const token of allTokens) {
    const value = token.type === "Block" ? `#${token.value}` : token.value;

    assert.strictEqual(
      value,
      input.slice(...token.range),
      // .replace(/\r\n/g, "\n"),
    );
  }
}

function checkLoc(ast: TOMLProgram, fileName: string, _code: string) {
  for (const token of ast.tokens) {
    assert.ok(
      token.range[0] < token.range[1],
      `No range on "${token.type} line:${token.loc.start.line} col:${token.loc.start.column}" in ${fileName}`,
    );
  }
  for (const token of ast.comments) {
    assert.ok(
      token.range[0] < token.range[1],
      `No range on "${token.type} line:${token.loc.start.line} col:${token.loc.start.column}" in ${fileName}`,
    );
  }
  traverseNodes(ast, {
    enterNode(node, parent) {
      if (node.type !== "Program" && node.type !== "TOMLTopLevelTable") {
        assert.ok(
          node.range[0] < node.range[1],
          `No range on "${node.type} line:${node.loc.start.line} col:${node.loc.start.column}" in ${fileName}`,
        );
      }
      if (node.type === "TOMLKeyValue") {
        // TODO
      }
      if (parent) {
        assert.ok(
          parent.range[0] <= node.range[0],
          `overlap range[0] on "${parent.type} line:${parent.loc.start.line} col:${parent.loc.start.column}" > "${node.type} line:${node.loc.start.line} col:${node.loc.start.column}" in ${fileName}`,
        );
        assert.ok(
          node.range[1] <= parent.range[1],
          `overlap range[1] on "${parent.type} line:${parent.loc.end.line} col:${parent.loc.end.column}" > "${node.type} line:${node.loc.end.line} col:${node.loc.end.column}" in ${fileName}`,
        );

        assert.ok(
          parent.loc.start.line <= node.loc.start.line,
          `overlap loc.start.line on "${parent.type} line:${parent.loc.start.line} col:${parent.loc.start.column}" > "${node.type} line:${node.loc.start.line} col:${node.loc.start.column}" in ${fileName}`,
        );
        if (parent.loc.start.line === node.loc.start.line) {
          assert.ok(
            parent.loc.start.column <= node.loc.start.column,
            `overlap loc.start.column on "${parent.type} line:${parent.loc.start.line} col:${parent.loc.start.column}" > "${node.type} line:${node.loc.start.line} col:${node.loc.start.column}" in ${fileName}`,
          );
        }

        assert.ok(
          node.loc.end.line <= parent.loc.end.line,
          `overlap loc.end.line on "${parent.type} line:${parent.loc.end.line} col:${parent.loc.end.column}" > "${node.type} line:${node.loc.end.line} col:${node.loc.end.column}" in ${fileName}`,
        );
        if (parent.loc.end.line === node.loc.end.line) {
          assert.ok(
            node.loc.end.column <= parent.loc.end.column,
            `overlap loc.end.column on "${parent.type} line:${parent.loc.end.line} col:${parent.loc.end.column}" > "${node.type} line:${node.loc.end.line} col:${node.loc.end.column}" in ${fileName}`,
          );
        }
      }
    },
    leaveNode() {
      // noop
    },
  });
}
