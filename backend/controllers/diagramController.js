import { askJson } from "../utils/aiJson.js";
import { normalizeDiagram } from "../utils/diagram.js";

const SYSTEM_PROMPT = `You are a principal software architect. You draw clear architecture maps.

Rules:
- Flow from top to bottom: clients, then entry points, then services, then data stores.
- Every node needs a unique string id and a step number in reading order.
- Every edge connects two existing ids and has a short action label, such as "POST /login" or "Cache miss".
- A decisionNode has one edge per outcome, labelled with the outcome.
- 4 to 14 nodes unless the request needs more.

Node types:
- circleNode: users, clients, external triggers
- archNode: services, servers, workers, modules
- decisionNode: a branch, such as "Token valid?"
- queueNode: queues and streams
- dbNode: databases

Return raw JSON only:
{"title":"","keyIdea":"one sentence","nodes":[{"id":"n1","type":"archNode","step":1,"label":"","subtitle":"what it does","techBadge":"exact technology","technology":"react|nextjs|nodejs|python|go|postgres|mongodb|redis|kafka|docker|kubernetes|aws|nginx|graphql|generic","color":"indigo|emerald|amber|rose|cyan|slate"}],"edges":[{"source":"n1","target":"n2","label":""}]}`;

export const generateDiagramFromPrompt = async (req, res) => {
  try {
    const { prompt, current } = req.body;
    if (typeof prompt !== "string" || !prompt.trim()) {
      return res.status(400).json({ error: "Describe what you want to map." });
    }

    const existing = current?.nodes?.length ? normalizeDiagram(current) : null;
    const diagram = normalizeDiagram(
      await askJson({
        temperature: 0.1,
        max_tokens: 3500,
        system: SYSTEM_PROMPT,
        user: existing
          ? `Current map:\n${JSON.stringify(existing)}\n\nChange it as follows. Keep the id and text of every node the request does not mention, and return the complete map.\nRequest: ${prompt.trim()}`
          : `Draw an architecture map for: ${prompt.trim()}`
      })
    );

    if (diagram.nodes.length === 0) {
      return res.status(502).json({ error: "The AI did not return a usable map. Try describing the system in more detail." });
    }
    return res.json({ success: true, diagram });
  } catch (error) {
    if (!error.status) console.error("Diagram generation error:", error);
    return res.status(error.status || 500).json({ error: error.status ? error.message : "Failed to generate the map." });
  }
};
