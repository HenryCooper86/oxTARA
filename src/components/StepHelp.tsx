export type HelpTopic = "boundary" | "assets" | "harm" | "attack" | "threat" | "path" | "treatment";

const HELP: Record<HelpTopic, { term: string; meaning: string; purpose: string; example: string }> = {
  boundary: {
    term: "system boundaries",
    meaning: "A system boundary describes what this assessment includes, what it excludes, and the interfaces crossing between them. The formal model calls it an item.",
    purpose: "A clear scope keeps later assets and threats tied to the system you are actually assessing.",
    example: "Include the gateway's diagnostic routing and CAN interfaces. State whether the cloud service and braking software are outside this assessment.",
  },
  assets: {
    term: "assets",
    meaning: "An asset is something that needs protection: data, a function, a device, a service, or a communication channel.",
    purpose: "Naming what matters makes it possible to describe the harm if its confidentiality, integrity, or availability is lost.",
    example: "Diagnostic routing rules are an asset. Unauthorized changes could allow commands to reach a protected vehicle network.",
  },
  harm: {
    term: "damage scenarios",
    meaning: "A damage scenario describes the harm to people or organizations if an asset is compromised.",
    purpose: "It explains the consequence of an attack and supports the safety, financial, operational, and privacy impact ratings.",
    example: "A diagnostic command makes braking unavailable while driving. Explain the operating assumptions and evidence behind each impact rating.",
  },
  threat: {
    term: "threat scenarios",
    meaning: "A threat scenario describes an unwanted action against an asset. STRIDE groups threats by the kind of security failure, such as tampering or spoofing.",
    purpose: "It connects the asset and possible harm to an attack you can investigate.",
    example: "An attacker alters gateway routing rules so unauthorized diagnostic commands can reach the braking ECU.",
  },
  attack: {
    term: "threats and attack paths",
    meaning: "A threat describes what could go wrong; an attack path describes how an attacker could make it happen.",
    purpose: "Credible steps and explicit assumptions make feasibility ratings reviewable.",
    example: "Start from a compromised telematics unit, cross the gateway's diagnostic interface, then send an unauthorized command to the braking ECU.",
  },
  path: {
    term: "attack paths",
    meaning: "An attack path describes the entry point and steps needed to carry out a threat. Feasibility describes how practical those steps are for an attacker.",
    purpose: "Linking the path to harm and explaining its ratings makes the resulting risk traceable.",
    example: "A compromised telematics unit sends a diagnostic request through permissive gateway routing. Record required access, equipment, knowledge, and time in the rationale.",
  },
  treatment: {
    term: "risk treatment",
    meaning: "Treatment records what you intend to do about a risk and why. A control is a measure intended to reduce the risk.",
    purpose: "The decision, ownership, and supporting evidence explain how the risk will be handled. Recording them does not itself establish approval or effectiveness.",
    example: "Restrict diagnostic routing and require authorization. Link test evidence showing the restriction works, then review the remaining risk.",
  },
};

export function StepHelp({ topic }: { topic: HelpTopic }) {
  const help = HELP[topic];
  return (
    <details className="step-help" key={topic}>
      <summary>Explain {help.term}</summary>
      <div><p>{help.meaning}</p><p><b>Why it matters:</b> {help.purpose}</p><p><b>Example:</b> {help.example}</p></div>
    </details>
  );
}
