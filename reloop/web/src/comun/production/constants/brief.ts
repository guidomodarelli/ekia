/**
 * Keeps editable fields and input limits consistent between the form and the Worker.
 * @module production/constants/brief
 */
import type { Brief } from "../workspace.ts";

export const briefFields = {
  title: "Nombre del proyecto",
  profile: "Persona",
  style: "Estilo",
  goal: "¿Qué querés conseguir?",
  audience: "¿Quién lo va a ver?",
  concern: "¿Qué le preocupa?",
  known: "¿Qué sabe ya?",
  unfamiliar: "¿Qué hay que explicarle?",
  takeaway: "¿Qué querés que entienda?",
  action: "¿Qué querés que haga?",
  avoid: "¿Qué hay que evitar?",
  notes: "Dirección y material de apoyo",
} satisfies Record<Exclude<keyof Brief, "metric" | "resources">, string>;

export const briefLimits = { title: 160, identity: 64, paragraph: 1500, resources: 100, source: 240 };
export const emptyBrief: Brief = {
  title: "",
  profile: "",
  style: "",
  goal: "",
  audience: "",
  concern: "",
  known: "",
  unfamiliar: "",
  takeaway: "",
  action: "",
  avoid: "",
  notes: "",
  metric: "",
  resources: [],
};
