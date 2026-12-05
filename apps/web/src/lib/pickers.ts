import type { ClientDto, InventoryItemDto, PatientDto } from "@vetsync/shared";
import { api, query } from "./client-api";

export const searchClients = (q: string) => api<ClientDto[]>(`/clients${query({ q, take: 20 })}`);
export const searchPatients = (q: string) => api<PatientDto[]>(`/patients${query({ q, take: 20 })}`);
export const searchItems = (q: string) => api<InventoryItemDto[]>(`/inventory${query({ q, take: 20 })}`);
