package cn.edu.nju.Iot_Verify.component.nusmv;

import cn.edu.nju.Iot_Verify.component.nusmv.executor.NusmvExecutor.SpecCheckResult;
import cn.edu.nju.Iot_Verify.component.nusmv.generator.SmvGenerationContext;
import cn.edu.nju.Iot_Verify.dto.verification.AntecedentReachability;
import cn.edu.nju.Iot_Verify.util.SmvIntegerLiteral;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.StringJoiner;
import java.util.regex.Pattern;

/**
 * Pairs each NuSMV per-property verdict with the specification the generator emitted for it.
 *
 * <p>Board verification and automatic-fix forward verification both need to know <em>which</em>
 * specification a verdict describes, not only whether all of them passed, so the matching rule lives
 * here once rather than in each caller.
 */
public final class SpecResultAlignment {

    private static final Pattern SPEC_KIND_PREFIX = Pattern.compile("(?i)^(?:CTL|LTL)\\s*SPEC\\s+");
    private static final Pattern FORMULA_TOKEN = Pattern.compile(
            "([+-]?[0-9]+)|([A-Za-z_][A-Za-z_0-9.]*)|!=|<=|>=|->|\\S");
    private static final int TEMPORAL_PRECEDENCE = 4;

    private SpecResultAlignment() {
    }

    /**
     * @param aligned one slot per emitted specification, in emission order; unmatched or ambiguous
     *                expressions have a {@code null} slot
     */
    public record Alignment(List<SpecCheckResult> aligned, List<SpecCheckResult> antecedents,
                            int expectedResultCount, int returnedResultCount, int matchedResultCount,
                            boolean reordered) {
        public boolean complete() {
            return matchedResultCount == expectedResultCount && matchedResultCount == returnedResultCount;
        }

        public AntecedentReachability antecedentReachability(int index,
                SmvGenerationContext.EmittedSpec emitted) {
            if (emitted.spec() == null
                    || !AntecedentReachability.appliesTo(emitted.spec().getTemplateId())) {
                return AntecedentReachability.NOT_APPLICABLE;
            }
            SpecCheckResult result = antecedents.get(index);
            if (result == null) return AntecedentReachability.INCONCLUSIVE;
            return result.isPassed() ? AntecedentReachability.UNREACHABLE : AntecedentReachability.REACHABLE;
        }
    }

    public static Alignment align(List<SpecCheckResult> rawSpecResults,
                                  List<SmvGenerationContext.EmittedSpec> emittedSpecs) {
        Map<String, Deque<SpecCheckResult>> byExpression = new HashMap<>();
        Set<String> contradictoryResults = new HashSet<>();
        for (SpecCheckResult result : rawSpecResults) {
            if (result == null) continue;
            String key = normalizeSpecExpression(result.getSpecExpression());
            if (key.isBlank()) continue;
            Deque<SpecCheckResult> matches = byExpression.computeIfAbsent(key, ignored -> new ArrayDeque<>());
            if (!matches.isEmpty() && matches.getFirst().isPassed() != result.isPassed()) {
                contradictoryResults.add(key);
            }
            matches.add(result);
        }
        byExpression.keySet().removeAll(contradictoryResults);

        List<SpecCheckResult> aligned = new ArrayList<>(emittedSpecs.size());
        List<SpecCheckResult> antecedents = new ArrayList<>(emittedSpecs.size());
        int expectedResultCount = 0;
        int matchedResultCount = 0;
        boolean reordered = false;
        for (var emitted : emittedSpecs) {
            SpecCheckResult property = takeResult(byExpression, emitted != null ? emitted.expression() : null);
            aligned.add(property);
            if (property != null) {
                matchedResultCount++;
                reordered |= returnedOutOfOrder(rawSpecResults, expectedResultCount, property);
            }
            expectedResultCount++;

            String antecedentExpression = emitted != null ? emitted.antecedentExpression() : null;
            SpecCheckResult antecedent = takeResult(byExpression, antecedentExpression);
            antecedents.add(antecedent);
            if (antecedent != null) {
                matchedResultCount++;
                reordered |= returnedOutOfOrder(rawSpecResults, expectedResultCount, antecedent);
            }
            if (antecedentExpression != null) expectedResultCount++;
        }
        return new Alignment(aligned, antecedents, expectedResultCount, rawSpecResults.size(), matchedResultCount,
                reordered);
    }

    private static SpecCheckResult takeResult(Map<String, Deque<SpecCheckResult>> results, String expression) {
        Deque<SpecCheckResult> matches = results.get(normalizeSpecExpression(expression));
        return matches == null ? null : matches.pollFirst();
    }

    private static boolean returnedOutOfOrder(List<SpecCheckResult> raw, int index, SpecCheckResult result) {
        return index >= raw.size() || raw.get(index) != result;
    }

    /**
     * Postfix for the operator subset emitted by SmvSpecificationBuilder. NuSMV's printer can add
     * or remove redundant parentheses, so compare the operator tree while preserving grouping
     * and identifier case. Unknown syntax stays unmatched.
     */
    private static String normalizeSpecExpression(String expression) {
        if (expression == null) return "";
        var tokens = FORMULA_TOKEN.matcher(SPEC_KIND_PREFIX.matcher(expression.strip()).replaceFirst(""));
        StringJoiner postfix = new StringJoiner(" ");
        Deque<String> operators = new ArrayDeque<>();
        boolean needsOperand = true;
        while (tokens.find()) {
            String token = tokens.group();
            if ("(".equals(token)) {
                if (!needsOperand) return "";
                operators.push(token);
            } else if (")".equals(token)) {
                if (needsOperand) return "";
                while (!operators.isEmpty() && !"(".equals(operators.peek())) {
                    postfix.add(operators.pop());
                }
                if (operators.isEmpty()) return "";
                operators.pop();
            } else if (needsOperand) {
                if (isPrefixOperator(token)) {
                    operators.push(token);
                } else if (tokens.group(1) != null) {
                    try {
                        // NuSMV prints authored literals such as +003 and -003 as 3 and -3.
                        postfix.add(Integer.toString(SmvIntegerLiteral.parse(token)));
                    } catch (NumberFormatException e) {
                        return "";
                    }
                    needsOperand = false;
                } else if (tokens.group(2) != null) {
                    postfix.add(token);
                    needsOperand = false;
                } else {
                    return "";
                }
            } else {
                int precedence = precedence(token);
                if (precedence == 0 || isPrefixOperator(token)) return "";
                // Implication associates to the right. Other binary operators associate to the left.
                int popPrecedence = "->".equals(token) ? precedence + 1 : precedence;
                while (!operators.isEmpty() && precedence(operators.peek()) >= popPrecedence) {
                    postfix.add(operators.pop());
                }
                operators.push(token);
                needsOperand = true;
            }
        }
        if (needsOperand) return "";
        while (!operators.isEmpty()) {
            String operator = operators.pop();
            if ("(".equals(operator)) return "";
            postfix.add(operator);
        }
        return postfix.toString();
    }

    private static boolean isPrefixOperator(String operator) {
        return "!".equals(operator) || precedence(operator) == TEMPORAL_PRECEDENCE;
    }

    private static int precedence(String operator) {
        return switch (operator) {
            case "->" -> 1;
            case "|" -> 2;
            case "&" -> 3;
            case "AG", "AF", "AX", "EF", "EG", "EX", "F", "G" -> TEMPORAL_PRECEDENCE;
            case "=", "!=", "<", "<=", ">", ">=" -> 5;
            case "!" -> 6;
            default -> 0;
        };
    }
}
