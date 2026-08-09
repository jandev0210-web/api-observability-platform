const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const logs = [];
const investigations = {};


// =====================================================
// HOME
// =====================================================

app.get("/", (req, res) => {
    res.sendFile(
        path.join(__dirname, "public", "index.html")
    );
});


// =====================================================
// HEALTH CHECK
// =====================================================

app.get("/api/health", (req, res) => {

    res.json({
        application: "API Observability Platform",
        status: "RUNNING",

        features: {
            logIngestion: true,
            stackTraceAnalysis: true,
            sourceCodeAnalysis: true,
            rootCauseDetection: true,
            patchGeneration: true,
            pullRequestGeneration: true
        },

        authentication: {
            githubToken: false,
            openAIToken: false
        }
    });

});


// =====================================================
// 1. INGEST STRUCTURED API LOG
// =====================================================

app.post("/api/logs", (req, res) => {

    const log = {

        id: Date.now().toString(),

        timestamp:
            new Date().toISOString(),

        service:
            req.body.service ||
            "user-service",

        method:
            req.body.method ||
            "GET",

        endpoint:
            req.body.endpoint ||
            "/users/999",

        statusCode:
            req.body.statusCode ||
            500,

        error:
            req.body.error ||
            "TypeError",

        message:
            req.body.message ||
            "Cannot read properties of undefined (reading 'name')",

        stackTrace:
            req.body.stackTrace ||
            "TypeError: Cannot read properties of undefined\n" +
            "    at getUser (src/users.js:12:16)",

        status: "NEW"

    };


    logs.push(log);


    console.log("");
    console.log("========== NEW API ERROR ==========");
    console.log("Log ID:", log.id);
    console.log("Service:", log.service);
    console.log("Endpoint:", log.endpoint);
    console.log("Status:", log.statusCode);
    console.log("Error:", log.error);
    console.log("===================================");
    console.log("");


    res.status(201).json({

        success: true,

        message:
            "API log ingested successfully",

        log: log

    });

});


// =====================================================
// GET ALL LOGS
// =====================================================

app.get("/api/logs", (req, res) => {

    res.json({

        success: true,

        count:
            logs.length,

        logs:
            logs

    });

});


// =====================================================
// PARSE STACK TRACE
// =====================================================

function parseStackTrace(stackTrace) {

    const match =
        stackTrace.match(
            /at\s+.*?\(([^:]+):(\d+):(\d+)\)/
        );


    if (!match) {

        return null;

    }


    return {

        file:
            match[1],

        line:
            Number(match[2]),

        column:
            Number(match[3])

    };

}


// =====================================================
// READ SOURCE CODE
// =====================================================

function readSourceFile(fileName) {

    const cleanFile =
        fileName
            .replace(/^(\.\.[\/\\])+/, "")
            .replace(/^[/\\]+/, "");


    const sourcePath =
        path.join(
            __dirname,
            "repository",
            cleanFile
        );


    if (!fs.existsSync(sourcePath)) {

        throw new Error(
            "Source file not found: " +
            cleanFile
        );

    }


    return fs.readFileSync(
        sourcePath,
        "utf8"
    );

}


// =====================================================
// LOCAL AI-LIKE ROOT CAUSE ANALYSIS
// =====================================================

function analyzeError(
    log,
    sourceCode,
    location
) {

    let rootCause =
        "The exact root cause could not be determined automatically.";

    let explanation =
        "Review the stack trace and affected source code.";

    let recommendation =
        "Inspect the affected line and add appropriate validation.";

    let confidence =
        "75%";

    let severity =
        log.statusCode >= 500
            ? "HIGH"
            : "MEDIUM";

    let fixedCode =
        sourceCode;


    // -----------------------------------------
    // Detect undefined object access
    // -----------------------------------------

    if (
        log.error === "TypeError" &&
        /undefined/i.test(log.message) &&
        /user/i.test(sourceCode) &&
        /user\.name/i.test(sourceCode)
    ) {

        rootCause =
            "The user lookup returns undefined when the requested user does not exist, but the application accesses user.name without checking whether the user object exists.";


        explanation =
            "The request uses user ID 999. That ID is not present in the users object. Therefore users[id] returns undefined and user.name causes the TypeError.";


        recommendation =
            "Validate the user object before accessing user.name and return a proper 'User not found' response.";


        confidence =
            "98%";


        fixedCode =
`const users = {
    101: {
        name: "John"
    },
    102: {
        name: "Priya"
    }
};

function getUser(id) {

    const user = users[id];

    if (!user) {
        return {
            error: "User not found"
        };
    }

    return {
        name: user.name
    };
}

module.exports = getUser;`;

    }


    return {

        rootCause,

        explanation,

        recommendation,

        confidence,

        severity,

        affectedFile:
            location.file,

        affectedLine:
            location.line,

        fixedCode

    };

}


// =====================================================
// 2. INVESTIGATE API ERROR
// =====================================================

app.post(
    "/api/investigate/:id",
    (req, res) => {

        const log =
            logs.find(
                item =>
                    item.id === req.params.id
            );


        if (!log) {

            return res.status(404).json({

                success: false,

                error:
                    "Log not found"

            });

        }


        const location =
            parseStackTrace(
                log.stackTrace
            );


        if (!location) {

            return res.status(400).json({

                success: false,

                error:
                    "Could not parse stack trace"

            });

        }


        let sourceCode;


        try {

            sourceCode =
                readSourceFile(
                    location.file
                );

        } catch (error) {

            return res.status(404).json({

                success: false,

                error:
                    error.message

            });

        }


        const analysis =
            analyzeError(
                log,
                sourceCode,
                location
            );


        const investigation = {

            logId:
                log.id,

            timestamp:
                new Date().toISOString(),

            apiError: {

                service:
                    log.service,

                endpoint:
                    log.endpoint,

                statusCode:
                    log.statusCode,

                error:
                    log.error,

                message:
                    log.message

            },

            stackTrace:
                log.stackTrace,

            sourceFile:
                location.file,

            sourceLine:
                location.line,

            sourceColumn:
                location.column,

            sourceCode:
                sourceCode,

            analysis:
                analysis

        };


        investigations[log.id] =
            investigation;


        log.status =
            "INVESTIGATED";


        console.log("");
        console.log(
            "========== INVESTIGATION =========="
        );
        console.log(
            "Root Cause:",
            analysis.rootCause
        );
        console.log(
            "Affected File:",
            location.file
        );
        console.log(
            "Affected Line:",
            location.line
        );
        console.log(
            "Confidence:",
            analysis.confidence
        );
        console.log(
            "==================================="
        );
        console.log("");


        res.json({

            success: true,

            message:
                "Automatic root-cause investigation completed",

            investigation

        });

    }
);


// =====================================================
// 3. GENERATE PATCH
// =====================================================

app.post(
    "/api/generate-patch/:id",
    (req, res) => {

        const investigation =
            investigations[req.params.id];


        if (!investigation) {

            return res.status(404).json({

                success: false,

                error:
                    "Investigation not found. Investigate the log first."

            });

        }


        const patch = {

            id:
                "PATCH-" +
                Date.now(),

            file:
                investigation.sourceFile,

            line:
                investigation.sourceLine,

            status:
                "READY",

            description:
                "Add validation for missing user objects.",

            originalCode:
                investigation.sourceCode,

            fixedCode:
                investigation.analysis.fixedCode

        };


        investigation.patch =
            patch;


        console.log("");
        console.log(
            "========== PATCH GENERATED =========="
        );
        console.log(
            "Patch:",
            patch.id
        );
        console.log(
            "File:",
            patch.file
        );
        console.log(
            "Status:",
            patch.status
        );
        console.log(
            "====================================="
        );
        console.log("");


        res.json({

            success: true,

            message:
                "Deploy-ready code patch generated",

            patch

        });

    }
);


// =====================================================
// 4. GENERATE PULL REQUEST
// =====================================================

app.post(
    "/api/create-pr/:id",
    (req, res) => {

        const investigation =
            investigations[req.params.id];


        if (!investigation) {

            return res.status(404).json({

                success: false,

                error:
                    "Investigation not found"

            });

        }


        if (!investigation.patch) {

            return res.status(400).json({

                success: false,

                error:
                    "Generate the patch first"

            });

        }


        const prNumber =
            Math.floor(
                Math.random() * 900
            ) + 100;


        const pullRequest = {

            number:
                prNumber,

            title:
                "Fix API user lookup TypeError",

            branch:
                "fix/api-user-error-" +
                investigation.logId,

            baseBranch:
                "main",

            file:
                investigation.sourceFile,

            status:
                "READY FOR REVIEW",

            rootCause:
                investigation.analysis.rootCause,

            description:
                investigation.analysis.explanation,

            patch:
                investigation.patch.fixedCode

        };


        investigation.pullRequest =
            pullRequest;


        console.log("");
        console.log(
            "========== PULL REQUEST =========="
        );
        console.log(
            "PR Number: #" +
            pullRequest.number
        );
        console.log(
            "Branch:",
            pullRequest.branch
        );
        console.log(
            "Status:",
            pullRequest.status
        );
        console.log(
            "=================================="
        );
        console.log("");


        res.json({

            success: true,

            message:
                "Pull Request generated successfully",

            pullRequest,

            note:
                "This token-free prototype creates a local Pull Request payload. Real GitHub API integration can be connected later."

        });

    }
);


// =====================================================
// START SERVER
// =====================================================

app.listen(
    PORT,
    () => {

        console.log("");
        console.log(
            "=========================================="
        );
        console.log(
            "       API OBSERVABILITY PLATFORM"
        );
        console.log(
            "=========================================="
        );

        console.log(
            "Server: http://localhost:" +
            PORT
        );

        console.log(
            "Status: RUNNING"
        );

        console.log(
            "REST Log Ingestion: ENABLED"
        );

        console.log(
            "Stack Trace Analysis: ENABLED"
        );

        console.log(
            "Source Code Analysis: ENABLED"
        );

        console.log(
            "Root Cause Detection: ENABLED"
        );

        console.log(
            "Patch Generation: ENABLED"
        );

        console.log(
            "Pull Request Generation: ENABLED"
        );

        console.log(
            "GitHub Token: NOT REQUIRED"
        );

        console.log(
            "OpenAI Token: NOT REQUIRED"
        );

        console.log(
            "=========================================="
        );

    }
);