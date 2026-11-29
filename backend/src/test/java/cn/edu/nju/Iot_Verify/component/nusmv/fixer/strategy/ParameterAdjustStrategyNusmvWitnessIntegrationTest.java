package cn.edu.nju.Iot_Verify.component.nusmv.fixer.strategy;

import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

/**
 * Real NuSMV smoke coverage for the witness-extraction assumption used by
 * ParameterAdjustStrategy. The strategy relies on a false negated CTL spec
 * producing a counterexample that includes FROZENVAR assignments.
 */
class ParameterAdjustStrategyNusmvWitnessIntegrationTest {

    private static final Pattern SUPPORTED_NUSMV_BANNER =
            Pattern.compile("(?m)^\\*{3} This is NuSMV 2\\.[67](?:\\.\\d+)?(?=\\s|$)");

    @TempDir
    Path tempDir;

    @Test
    void falseEfAndEgCounterexamplesExposeFrozenVarAssignments() throws Exception {
        String nusmv = findNusmvExecutable();
        requireNusmvInCi(nusmv);
        Assumptions.assumeTrue(nusmv != null, "NuSMV executable not found");

        assertFalseSpecExposesLambda(nusmv, "EF(lambda = 1)", "ef_false.smv");
        assertFalseSpecExposesLambda(nusmv, "EG(lambda = 1)", "eg_false.smv");
        assertFalseSpecExposesLambda(nusmv, "EF((lambda = 1) & EG(!s))", "ef_nested_eg_false.smv");
    }

    @Test
    void parameterizedModelAcceptsPinnedInitialStateAndExposesFrozenVar() throws Exception {
        String nusmv = findNusmvExecutable();
        requireNusmvInCi(nusmv);
        Assumptions.assumeTrue(nusmv != null, "NuSMV executable not found");

        Path model = tempDir.resolve("parameterized_pinned_initial_state.smv");
        Files.writeString(model, """
                MODULE Device
                VAR
                  Power : {off, on};
                ASSIGN
                  init(Power) := {off, on};
                  next(Power) := Power;

                MODULE main
                FROZENVAR
                  lambda : boolean;
                VAR
                  light_1 : Device;
                INIT light_1.Power = on;
                CTLSPEC EF(light_1.Power = off | lambda)
                """, StandardCharsets.US_ASCII);

        Process process = new ProcessBuilder(nusmv, model.toString())
                .redirectErrorStream(true)
                .start();
        boolean finished = process.waitFor(Duration.ofSeconds(10).toMillis(), TimeUnit.MILLISECONDS);
        if (!finished) {
            process.destroyForcibly();
        }
        assertTrue(finished, "NuSMV did not finish within timeout");

        String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        assertEquals(0, process.exitValue(), output);
        requireNusmvVersionFromModelRun(output);
        assertTrue(output.toLowerCase().contains("is false"), output);
        assertTrue(output.matches("(?s).*light_1\\.Power\\s*=\\s*on.*"), output);
        assertTrue(output.matches("(?is).*lambda\\s*=\\s*false.*"), output);
    }

    private void requireNusmvInCi(String nusmv) {
        if (nusmv != null) {
            return;
        }
        if (isCi()) {
            fail("NuSMV executable not found. CI must expose NuSMV 2.6 or 2.7 via NUSMV_PATH or PATH.");
        }
    }

    private void assertFalseSpecExposesLambda(String nusmv, String ctlSpec, String fileName) throws Exception {
        Path model = tempDir.resolve(fileName);
        Files.writeString(model, """
                MODULE main
                FROZENVAR
                  lambda : 0..1;
                VAR
                  s : boolean;
                ASSIGN
                  init(s) := FALSE;
                  next(s) := s;
                CTLSPEC %s
                """.formatted(ctlSpec), StandardCharsets.US_ASCII);

        Process process = new ProcessBuilder(nusmv, model.toString())
                .redirectErrorStream(true)
                .start();
        boolean finished = process.waitFor(Duration.ofSeconds(10).toMillis(), TimeUnit.MILLISECONDS);
        if (!finished) {
            process.destroyForcibly();
        }
        assertTrue(finished, "NuSMV did not finish within timeout");

        String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        assertEquals(0, process.exitValue(), output);
        requireNusmvVersionFromModelRun(output);
        assertTrue(output.toLowerCase().contains("is false"), output);
        assertTrue(output.matches("(?s).*lambda\\s*=\\s*0.*"), output);
    }

    private void requireNusmvVersionFromModelRun(String output) {
        if (SUPPORTED_NUSMV_BANNER.matcher(output).find()) {
            return;
        }
        String firstLine = output.lines().findFirst().orElse(output);
        if (isCi()) {
            fail("Expected NuSMV 2.6 or 2.7 in CI, but the executable reported:\n" + firstLine);
        }
        Assumptions.assumeTrue(false,
                "NuSMV 2.6 or 2.7 required for this smoke test, but found: " + firstLine);
    }

    private String findNusmvExecutable() throws IOException, InterruptedException {
        String fromEnv = System.getenv("NUSMV_PATH");
        if (fromEnv != null && !fromEnv.isBlank() && Files.exists(Path.of(fromEnv))) {
            return fromEnv;
        }

        List<String> command = new ArrayList<>();
        if (System.getProperty("os.name", "").toLowerCase().contains("win")) {
            command.add("where.exe");
        } else {
            command.add("which");
        }
        command.add("NuSMV");

        Process process = new ProcessBuilder(command)
                .redirectErrorStream(true)
                .start();
        boolean finished = process.waitFor(5, TimeUnit.SECONDS);
        if (!finished || process.exitValue() != 0) {
            return null;
        }
        String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8).trim();
        if (output.isBlank()) {
            return null;
        }
        return output.lines().findFirst().orElse(null);
    }

    private boolean isCi() {
        return "true".equalsIgnoreCase(System.getenv("CI"))
                || "true".equalsIgnoreCase(System.getenv("GITHUB_ACTIONS"));
    }
}
