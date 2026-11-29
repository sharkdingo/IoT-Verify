package cn.edu.nju.Iot_Verify.component.nusmv;

import cn.edu.nju.Iot_Verify.component.nusmv.executor.NusmvExecutor.SpecCheckResult;
import cn.edu.nju.Iot_Verify.component.nusmv.generator.SmvGenerationContext.EmittedSpec;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SpecResultAlignmentTest {

    @Test
    void aDiagnosticMustNeverBeBackfilledAsTheMissingProperty() {
        var emitted = new EmittedSpec(null, "response", "CTLSPEC AG(a -> AX b)", "CTLSPEC !EF(a)");
        var alignment = SpecResultAlignment.align(List.of(new SpecCheckResult("!(EF a)", false, null)), List.of(emitted));
        assertNull(alignment.aligned().get(0));
    }

    private static EmittedSpec emitted(String id, String expression) {
        return new EmittedSpec(null, id, expression);
    }

    @Test
    void reorderedResultsAreMatchedToTheirSpecificationByExpression() {
        SpecCheckResult b = new SpecCheckResult("AG b", false, null);
        SpecCheckResult a = new SpecCheckResult("AG a", true, null);

        SpecResultAlignment.Alignment alignment = SpecResultAlignment.align(
                List.of(b, a), List.of(emitted("s1", "CTLSPEC AG(a)"), emitted("s2", "CTLSPEC AG(b)")));

        assertSame(a, alignment.aligned().get(0));
        assertSame(b, alignment.aligned().get(1));
        assertTrue(alignment.reordered());
        assertTrue(alignment.complete());
    }

    @Test
    void anUnmatchedResultCannotFillTheMissingProperty() {
        SpecCheckResult a = new SpecCheckResult("AG a", true, null);
        SpecCheckResult changedEcho = new SpecCheckResult("AG something_else", false, null);

        SpecResultAlignment.Alignment alignment = SpecResultAlignment.align(
                List.of(a, changedEcho), List.of(emitted("s1", "CTLSPEC AG(a)"), emitted("s2", "CTLSPEC AG(b)")));

        assertSame(a, alignment.aligned().get(0));
        assertNull(alignment.aligned().get(1));
        assertFalse(alignment.reordered());
    }

    @Test
    void reorderedExpressionsKeepTheirOwnVerdictsWhenGroupingChangesMeaning() {
        var trueResult = new SpecCheckResult("AG ((a & b) | (c & d))", true, null);
        var falseResult = new SpecCheckResult("AG ((a & (b | c)) & d)", false, "trace");

        var alignment = SpecResultAlignment.align(List.of(falseResult, trueResult), List.of(
                emitted("disjunction", "CTLSPEC AG ((a & b) | (c & d))"),
                emitted("conjunction", "CTLSPEC AG (a & (b | c) & d)")));

        assertTrue(alignment.complete());
        assertSame(trueResult, alignment.aligned().get(0));
        assertSame(falseResult, alignment.aligned().get(1));
    }

    @Test
    void matchingTokensWithDifferentGroupingAreNotProofOfTheSubmittedProperty() {
        var returned = new SpecCheckResult("AG ((a & (b | c)) & d)", false, "trace");
        var alignment = SpecResultAlignment.align(List.of(returned),
                List.of(emitted("disjunction", "CTLSPEC AG ((a & b) | (c & d))")));

        assertFalse(alignment.complete());
        assertNull(alignment.aligned().get(0));
    }

    @Test
    void solverIntegerFormattingDoesNotChangePropertyIdentity() {
        var returned = new SpecCheckResult("AG (device.Temp >= 3 & device.Temp != -2)", true, null);
        var alignment = SpecResultAlignment.align(List.of(returned), List.of(
                emitted("temperature", "CTLSPEC AG(device.Temp >= +003 & device.Temp != -002)")));

        assertTrue(alignment.complete());
        assertSame(returned, alignment.aligned().get(0));
    }
}
