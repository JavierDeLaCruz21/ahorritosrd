-- Marca el ahorro previo declarado en el onboarding para que no cuente como ahorro del mes.
ALTER TABLE "GoalContribution" ADD COLUMN "isInitial" BOOLEAN NOT NULL DEFAULT false;
