"use client";
import { motion, useReducedMotion } from "motion/react";

const STEPS: [string, React.ReactNode, string][] = [
  ["The tenant speaks", <>“So I'm a tenant at <s className="hide" aria-label="address hidden">000 Wortman</s>.”</>, "This is a real tenant, recorded at a public City Council hearing. The recording was played into a live call. The address is hidden here."],
  ["The agent finds the building", <>One match in 187,122 registered buildings</>, "Speech-to-text got the street name wrong. The city's building register put it right, and the agent read the address back."],
  ["It picks out the facts", <>No hot water. Whole building.</>, "The model only fills in a form. Anything the caller did not say is thrown away."],
  ["Fixed rules set the urgency", <>Urgent</>, "Hot water is required all year. The rules come from the city's heat law, so the model never decides who can wait."],
  ["The caller hangs up", <>The ticket is saved anyway</>, "The call ended before the address was confirmed. The ticket says so, and asks a person to check it."],
];

export default function Call() {
  const still = useReducedMotion();
  return (
    <ol className="call">
      {STEPS.map(([name, big, small]) => (
        <motion.li key={name} initial={still ? false : { opacity: 0.15, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "0px 0px -22% 0px" }} transition={{ type: "spring", bounce: 0, duration: 0.6 }}>
          <h3>{name}</h3><p className="big">{big}</p><p>{small}</p>
        </motion.li>
      ))}
    </ol>
  );
}
