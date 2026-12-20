// This test extension registers a scripted provider in pi for session.test.mjs.
// On each model call, the scripted provider appends the input it received to
// NVL_PI_RECORD and consumes the next response from NVL_PI_SCRIPT.
// Subtasks call the model in no fixed order. A response with a "when" string
// waits for a call whose messages contain that string. Such a call gets that
// response before any response without a "when" string.
import fs from "node:fs";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
  getCurrentSystemPrompt,
  getCurrentTools,
} from "@earendil-works/pi-ai";

export default function scriptedProvider(pi) {
  const scriptFile = process.env.NVL_PI_SCRIPT;
  const recordFile = process.env.NVL_PI_RECORD;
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
    const input = JSON.stringify(context.messages);
    let at = steps.findIndex((s) => s.when && input.includes(s.when));
    if (at < 0) at = steps.findIndex((s) => !s.when);
    const [step] = at < 0 ? [] : steps.splice(at, 1);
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
