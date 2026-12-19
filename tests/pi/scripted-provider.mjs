// This test extension registers a scripted provider in pi for session.test.mjs.
// On each model call, the scripted provider appends the input it received to
// AINVIL_PI_RECORD and consumes the next response from AINVIL_PI_SCRIPT.
import fs from "node:fs";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
  getCurrentSystemPrompt,
  getCurrentTools,
} from "@earendil-works/pi-ai";

export default function scriptedProvider(pi) {
  const scriptFile = process.env.AINVIL_PI_SCRIPT;
  const recordFile = process.env.AINVIL_PI_RECORD;
  const faux = fauxProvider();

  const respond = (context) => {
    faux.appendResponses([respond]);
    if (recordFile) {
      const record = {
        systemPrompt: getCurrentSystemPrompt(context.messages),
        tools: getCurrentTools(context.messages).map((t) => t.name),
        messages: context.messages,
      };
      fs.appendFileSync(recordFile, `${JSON.stringify(record)}\n`);
    }
    const steps = scriptFile ? JSON.parse(fs.readFileSync(scriptFile, "utf8")) : [];
    const step = steps.shift();
    if (scriptFile) fs.writeFileSync(scriptFile, `${JSON.stringify(steps)}\n`);
    if (!step) throw new Error("The scripted model received an unexpected call.");
    if (step.toolCall) {
      return fauxAssistantMessage(
        [fauxToolCall(step.toolCall.name, step.toolCall.arguments)],
        { stopReason: "toolUse" },
      );
    }
    return fauxAssistantMessage(step.text ?? "");
  };

  faux.setResponses([respond, respond, respond, respond]);
  pi.registerProvider(faux.provider);
}
