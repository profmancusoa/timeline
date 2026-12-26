# Strumenti per costruire l'app: sul PC serve solo Docker.
# Costruendo l'immagine si accetta la licenza dell'Android SDK:
# https://developer.android.com/studio/terms
FROM eclipse-temurin:21-jdk
RUN apt-get update && apt-get install -y --no-install-recommends unzip && rm -rf /var/lib/apt/lists/*
ENV ANDROID_HOME=/sdk PATH=/sdk/cmdline-tools/latest/bin:/sdk/platform-tools:$PATH
RUN curl -fsSo /tmp/t.zip https://dl.google.com/android/repository/commandlinetools-linux-17093898_latest.zip \
 && mkdir -p /sdk/cmdline-tools && unzip -q /tmp/t.zip -d /sdk/cmdline-tools \
 && mv /sdk/cmdline-tools/cmdline-tools /sdk/cmdline-tools/latest && rm /tmp/t.zip \
 && yes | sdkmanager --licenses >/dev/null \
 && sdkmanager "platform-tools" "platforms;android-36" "build-tools;36.0.0" >/dev/null
COPY --from=gradle:9.9.4-jdk21 /opt/gradle /opt/gradle
# Le chiavi di firma restano nella cartella del progetto: se si perdono, per
# aggiornare l'app bisogna prima disinstallarla.
ENV PATH=/opt/gradle/bin:$PATH GRADLE_USER_HOME=/cache ANDROID_USER_HOME=/app/chiavi
RUN mkdir /cache /app && chown 1000:1000 /cache /app
WORKDIR /app
