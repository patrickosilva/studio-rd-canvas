ALTER TABLE "PlanoAssinatura"
  ADD COLUMN "permiteRecorrencia" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "linkRecorrencia" TEXT;
